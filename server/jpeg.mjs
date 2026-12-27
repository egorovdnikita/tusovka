import {Buffer} from 'node:buffer';
import {Invalid,maxImage} from '../src/validation.mjs';

// Проверка маркеров JPEG не заменяет декодирование и повторное кодирование.
export function jpeg(image,limit=maxImage) {
  if(!image)return null;
  const data=image.slice(23);
  const bad=()=>{throw new Invalid('Некорректный JPEG. Выберите другое фото.');};
  if(data.length>Math.ceil(limit/3)*4)throw new Invalid('Фото превышает допустимый размер после сжатия.');
  const buf=Buffer.from(data,'base64');
  if(buf.length<32||buf.length>limit||buf.toString('base64')!==data||
     buf.readUInt16BE(0)!==0xffd8||buf.readUInt16BE(buf.length-2)!==0xffd9)bad();
  let frame=false, scans=0, quant=false, huffman=false;
  for(let i=2;i<buf.length-2;){
    if(buf[i]!==255||i+4>buf.length-2)bad();
    const marker=buf[i+1], len=buf.readUInt16BE(i+2);
    if(len<2||i+2+len>buf.length-2)bad();
    if(marker===0xc0 || marker===0xc2){
      if(len<11||frame||buf[i+4]!==8)bad();
      const h=buf.readUInt16BE(i+5),w=buf.readUInt16BE(i+7),channels=buf[i+9];
      if(!h||!w||w>1280||h>1280||![1,3].includes(channels)||len!==8+3*channels)bad();
      frame=true;
    } else if(marker===0xda){
      if(!frame||!quant||!huffman||len<8||len!==6+2*buf[i+4]||++scans>32)bad();
      i+=2+len;
      const start=i;
      // Пропускаем экранированные байты и маркеры перезапуска внутри скана.
      while(i<buf.length-2){
        const pos=buf.indexOf(255,i);
        if(pos<0)bad();
        i=pos;
        const next=buf[pos+1];
        if(next!==0 && (next<0xd0 || next>0xd7))break;
        i+=2;
      }
      if(i===start)bad();
      continue;
    } else if(marker===0xdb)quant=true;
    else if(marker===0xc4)huffman=true;
    else if(![0xe0,0xe2,0xdd,0xee].includes(marker))bad();
    i+=2+len;
  }
  if(!scans)bad();
  return buf;
}
