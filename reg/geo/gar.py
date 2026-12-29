"""Обновление списков Якутска из выгрузки ГАР. Нужен только Python 3.9+."""
import argparse
import collections
import datetime
import gzip
import io
import json
from pathlib import Path
import re
import struct
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
import zlib


HERE = Path(__file__).resolve().parent
CITY = "152007.95234119.152072."
OKTMO = "98701000001"
VERSION = "2026.12.25"


class Gar:
    """Скачиваем оглавление ZIP64 и только указанные фрагменты региона 14."""

    def __init__(self, date):
        self.url = f"https://fias-file.nalog.ru/downloads/{date}/gar_xml.zip"
        self.cache = HERE.parents[1] / ".data" / "geo" / "gar" / date
        self.cache.mkdir(parents=True, exist_ok=True)
        file = self.cache / "size.txt"
        if not file.exists():
            with urllib.request.urlopen(urllib.request.Request(self.url, method="HEAD"), timeout=45) as response:
                file.write_text(str(int(response.headers["Content-Length"])))
        self.size = int(file.read_text())
        directory = self.cache / "directory.bin"
        if not directory.exists():
            directory.write_bytes(self.part(self.size - 400_000, 400_000))
        tail = directory.read_bytes()
        # zipfile даёт смещение относительно начала хвоста. Вернём пропущенный префикс.
        self.prefix = self.size - len(tail)
        with zipfile.ZipFile(io.BytesIO(tail)) as archive:
            self.index = archive.infolist()

    def part(self, pos, length):
        if not (0 <= pos < pos + length <= self.size and length <= 4_000_000):
            raise ValueError("Недопустимый диапазон ZIP")
        end = pos + length - 1
        request = urllib.request.Request(self.url, headers={"Range": f"bytes={pos}-{end}"})
        with urllib.request.urlopen(request, timeout=60) as response:
            if response.status != 206 or response.headers["Content-Range"] != f"bytes {pos}-{end}/{self.size}":
                raise ValueError("Сервер не подтвердил выдачу фрагмента ZIP")
            data = response.read(length)
            if len(data) != length:
                raise ValueError("Неполный фрагмент ZIP")
            return data

    def records(self, table):
        pattern = re.compile(table + r"_\d{8}_[\da-fA-F-]+\.XML")
        info, = (i for i in self.index if pattern.fullmatch(i.filename))
        if info.compress_type != zipfile.ZIP_DEFLATED or info.file_size > 400_000_000:
            raise ValueError("Неожиданный формат или размер таблицы ГАР")
        file = self.cache / (Path(info.filename).name + ".deflate")
        if not file.exists():
            start = self.prefix + info.header_offset
            header = self.part(start, 30)
            if header[:4] != b"PK\x03\x04":
                raise ValueError("Ошибка смещения в ZIP")
            start += 30 + sum(struct.unpack_from("<HH", header, 26))
            buf = bytearray()
            while len(buf) < info.compress_size:
                buf.extend(self.part(start + len(buf), min(4_000_000, info.compress_size - len(buf))))
            file.write_bytes(buf)

        decoder = zlib.decompressobj(-15)
        crc = length = 0
        parser = ET.XMLPullParser(["start", "end"])
        root = None
        with file.open("rb") as stream:
            while chunk := stream.read(65_536):
                block = decoder.decompress(chunk)
                length += len(block)
                crc = zlib.crc32(block, crc)
                parser.feed(block)
                for event, node in parser.read_events():
                    if root is None:
                        root = node
                    elif event == "end" and node is not root:
                        # У действующей записи может быть прежнее сокращение типа.
                        active = node.get("ISACTIVE") in ("1", "true") and node.get("ISACTUAL", "1") == "1"
                        if table == "AS_ADDR_OBJ_TYPES" or active:
                            yield node.attrib
                root.clear()
        parser.close()
        if not decoder.eof or length != info.file_size or crc != info.CRC:
            raise ValueError(f"Ошибка проверки {file.name}. Удалите повреждённый фрагмент и повторите.")


def sort_key(text):
    # Номера 2, 9, 10 в числовом порядке. Ё непосредственно после Е.
    pieces = re.split(r"(\d+)", text.casefold().replace("ё", "е\u0308"))
    return tuple(int(s) if i % 2 else s for i, s in enumerate(pieces)), text


def collect(source):
    kinds = {t["SHORTNAME"]: t["NAME"].lower() for t in source.records("AS_ADDR_OBJ_TYPES")
             if t["LEVEL"] == "8"}
    house_types = {t["ID"] for t in source.records("AS_HOUSE_TYPES")
                   if t["NAME"] in {"Дом", "Здание", "Строение", "Корпус"}}
    suffixes = {t["ID"]: t["SHORTNAME"] for t in source.records("AS_ADDHOUSE_TYPES")}
    objects = {r["OBJECTID"]: r for r in source.records("14/AS_ADDR_OBJ")}
    if objects["152072"]["OBJECTGUID"] != "884c84a2-0141-4652-962d-8a92989b88f7":
        raise ValueError("Изменился идентификатор города Якутска")

    streets = {}
    children = {}
    for row in source.records("14/AS_MUN_HIERARCHY"):
        if not row["PATH"].startswith(CITY):
            continue
        key = row["OBJECTID"]
        if objects.get(key, {}).get("LEVEL") == "8":
            if row.get("OKTMO") != OKTMO or key in streets:
                raise ValueError("Проверьте муниципальную иерархию улиц")
            obj = objects[key]
            name = kinds[obj["TYPENAME"]] + " " + obj["NAME"]
            parents = [objects[p] for p in row["PATH"][len(CITY):].split(".")[:-1]]
            area = ", ".join(p["TYPENAME"] + " " + p["NAME"] for p in parents)
            streets[key] = (name, area)
        elif objects.get(row.get("PARENTOBJID"), {}).get("LEVEL") == "8":
            children[key] = row["PARENTOBJID"]

    counts = collections.Counter(name for name, area in streets.values())
    labels = {key: name + (f" ({area})" if area and counts[name] > 1 else "")
              for key, (name, area) in streets.items()}
    if not labels or len(set(labels.values())) != len(labels):
        raise ValueError("Нужна проверка одноимённых улиц")
    ids = sorted(labels, key=lambda key: sort_key(labels[key]))
    houses = {k: {} for k in ids}
    for row in source.records("14/AS_HOUSES"):
        parent = children.get(row["OBJECTID"])
        if parent not in houses or row.get("HOUSETYPE") not in house_types:
            continue
        number = row.get("HOUSENUM", "").strip()
        if not number:
            continue
        for index in ("1", "2"):
            if row.get("ADDNUM" + index):
                number += " " + suffixes[row["ADDTYPE" + index]] + " " + row["ADDNUM" + index]
        # Оставляем исходное написание. При совпадении «21А» и «21а» выбираем «21А».
        group = houses[parent]
        key = number.casefold()
        group[key] = min(number, group.get(key, number))
    return [labels[k] for k in ids], [sorted(houses[k].values(), key=sort_key) for k in ids]


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--date", default=VERSION, help="Дата выпуска в формате ГГГГ.ММ.ДД")
    args = cli.parse_args()
    date = datetime.datetime.strptime(args.date, "%Y.%m.%d").strftime("%Y.%m.%d")
    labels, numbers = collect(Gar(date))
    total = sum(map(len, numbers))
    if not total or (date == VERSION and (len(labels), total) != (1126, 49255)):
        raise ValueError("Неожиданное число объектов")
    print(f"{date} · {len(labels)} объектов сети · {total} адресных номеров")
    for filename, data in [("streets.json", labels), ("houses.json", numbers)]:
        lines = [json.dumps(value, ensure_ascii=False, separators=(",", ":")) for value in data]
        content = ("[\n" + ",\n".join(lines) + "\n]\n").encode()
        (HERE / filename).write_bytes(content)
        print(f"{filename} · {len(content)} байт · gzip {len(gzip.compress(content))} байт")


if __name__ == "__main__":
    main()
