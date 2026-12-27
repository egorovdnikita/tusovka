const key = 'tusovka-v1';
const themes = {
  sport:'Спорт', games:'Настолки', anime:'Аниме', coffee:'Общение',
  music:'Музыка', photo:'Фото', study:'Учёба', other:'Другое'
};
const topics = {
  study: /уч[её]б|зач[её]т|экзамен|курсов|вышмат|матан|английск|защит[аыу]|домашк|лаборатор|сопромат/i,
  anime: /кино|фильм|аниме|фрирен|манг[ауиое]|косплей/i,
  sport: /спорт|коньк|пробеж|хокке|мяч|баскет|теннис|футбол|бег|волейбол|каток|хоккей|лыж|турник/i,
  music: /музык|гитар|концерт|песн|джем|караоке|акустик/i,
  photo: /фото|фотк|снимат|съ[её]мк/i,
  games: /warhammer|вархаммер|настол|уно(?:$|[^а-яё])|хаамыска|хабылык|шахмат|d&d|мафи|игр[аы]/i,
  coffee: /страшилк|карас|сайсар|общен|кофе|чай|знаком|посидел|кафе|столовк|кухн|оладь|прогулк/i
};
function detectTheme(title, description) {
  for (const str of [title, description]) {
    const theme = Object.keys(topics).find(name => topics[name].test(str));
    if (theme) return theme;
  }
  return 'other';
}

function yakutskNow() {
  return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 16);
}
function fullDate(date) {
  return new Date(date).toLocaleDateString('ru', {day:'numeric', month:'long', year:'numeric', timeZone:'UTC'});
}
function when(item, expanded = false, at = Date.now()) {
  const today=new Date(at+9*3600000).toISOString().slice(0,10);
  const tomorrow=new Date(at+33*3600000).toISOString().slice(0,10);
  const relative = item.date === today ? 'Сегодня' : item.date === tomorrow ? 'Завтра' : '';
  const date = fullDate(item.date);
  const short = item.date.slice(0,4) === today.slice(0,4) ? date.split(' ').slice(0,2).join(' ') : date;
  const label = expanded ? short : (relative || short);
  return label + ', ' + item.time;
}

// Координаты относятся к зданию или площади.
export const venues = {
  dorm: ['Общага 6Б', [129.70364,62.022256], 'Общежитие 6Б', 'Общежитие №6Б'],
  twenty: ['Общага №20', [129.70737,62.02038], 'Общежитие №20', 'Ойунского, 27/2'],
  main: ['ГУК', [129.70928,62.01978], 'ГУК СВФУ', 'Кулаковского, 42'],
  hub: ['ЦСИ', [129.70928,62.01978], 'ЦСИ СВФУ', 'Центр студенческих инициатив'],
  lab: ['УЛК', [129.7108,62.02165], 'УЛК СВФУ'],
  gym: ['СК «Триумф»', [129.698608,62.018755], 'Спорткомплекс «Триумф»', 'Триумф'],
  library: ['Нацбиблиотека', [129.72488,62.02564], 'Национальная библиотека'],
  cafe: ['Кофемат', [129.7332,62.02865], 'Кофемат, проспект Ленина, 28'],
  hall: ['Дом дружбы народов', [129.74028,62.0405]],
  square: ['Площадь Ленина', [129.732,62.027]]
};

const examples = [];
const normalizePlace = s=>s.toLowerCase().replace(/[^а-яёa-z0-9]/gi,'');
const placeIndex = new Map();
for (const [label,point,...aliases] of Object.values(venues)) {
  for (const name of [label,...aliases]) placeIndex.set(normalizePlace(name),point);
}
for (const item of examples) placeIndex.set(normalizePlace(item.place),item.point);
export function knownPlace(name) {
  return placeIndex.get(normalizePlace(name));
}

export function validPoint(p) {
  return Array.isArray(p) && p.length===2 && p.every(Number.isFinite) && Math.abs(p[0])<=180 && Math.abs(p[1])<=85;
}
export function mapLink(place,point) {
  return validPoint(point) ? 'https://2gis.ru/geo/'+point.join(',')+'?m='+point.join('%2C')+'%2F16'
    : 'https://2gis.ru/yakutsk/search/'+encodeURIComponent(place);
}

// Пиксели статической карты в проекции Web Mercator.
export function pickPoint([lon,lat],zoom,dx,dy) {
  const k = 2*Math.PI/(256*2**zoom);
  const y = Math.asinh(Math.tan(lat*Math.PI/180)) - dy*k;
  return [lon+dx*k*180/Math.PI,Math.atan(Math.sinh(y))*180/Math.PI].map(n=>+n.toFixed(6));
}

function groupLink(input) {
  const raw = input.trim();
  if (!raw) return '';
  const match = raw.match(/^(?:https:\/\/)?(t\.me|telegram\.me|chat\.whatsapp\.com)\/([^\s?#\\]+)(?:\?[^\s#]*)?$/i);
  if (!match) return null;
  const whatsapp = match[1].toLowerCase() === 'chat.whatsapp.com';
  const path = match[2].replace(/\/$/, '');
  if (whatsapp ? !/^[\w-]+$/.test(path) : !/^(?:(?:\+|joinchat\/)[\w-]+|[a-z][\w]{3,})$/i.test(path)) return null;
  return 'https://' + (whatsapp ? 'chat.whatsapp.com' : 't.me') + '/' + path;
}


// Для вымышленных встреч открываем сам сервис, не направляя людей в чужие группы.
export function groupTarget(item) {
  const url=groupLink(item.group || '');
  if(url)return {name:url.startsWith('https://t.me/')?'Telegram':'WhatsApp',url};
  if(!item.sample)return null;
  return item.demoMessenger==='WhatsApp'
    ? {name:'WhatsApp',url:'https://web.whatsapp.com/'}
    : {name:'Telegram',url:'https://web.telegram.org/'};
}

export function loadCreated() {
  try {
    const state = JSON.parse(localStorage.getItem(key));
    return (state?.created ?? []).filter(item => item && Object.hasOwn(themes,item.theme) &&
      typeof item.group === 'string' && groupLink(item.group) === item.group &&
      /^[a-z0-9]+$/.test(item.id) &&
      [item.id,item.title,item.date,item.time,item.place].every(x => typeof x === 'string'))
      .map(({directions,bring,...item}) => ({...item, sample:false,
        point:validPoint(item.point) ? item.point : item.point===null ? null : knownPlace(item.place),
        description:[item.description,directions,bring].filter(Boolean).join(' ')}));
  } catch { return []; }
}
export function saveCreated(items) {
  try {
    localStorage.setItem(key, JSON.stringify({created:items}));
    return true;
  } catch { return false; }
}
export function rankThemes(items) {
  const stats = new Map();
  for (const {theme,date,time,listed} of items) {
    if (!listed) continue;
    const start = date + time;
    const s = stats.get(theme) || {theme,count:0,first:start};
    s.count++;
    if (start < s.first) s.first = start;
    stats.set(theme,s);
  }
  const ranked = [...stats.values()].sort((a,b) => b.count - a.count || a.first.localeCompare(b.first));

  return ['', ...ranked.map(s => s.theme)];
}
const searchText = value => value.toLowerCase().replaceAll('ё','е').replace(/[‑‐]/g,'-');
export function matches(item, topic, query) {
  if (!item.listed || (topic && topic!==item.theme)) return false;
  const text = searchText([item.title,item.place,themes[item.theme],item.description,item.host].join(' '));
  return searchText(query.trim()).split(/\s+/).every(word=>text.includes(word));
}
export async function resizePhoto(file,limit=1024*1024) {
  const url = URL.createObjectURL(file);
  try {
    if (!/^image\/(jpeg|png|webp|avif)$/.test(file.type)) throw Error();
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    const scale = Math.min(1,1280 / Math.max(img.naturalWidth,img.naturalHeight));
    canvas.width = Math.max(1,Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1,Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,0,0,canvas.width,canvas.height);

    for(const quality of [.8,.68,.55,.42]){
      const result=canvas.toDataURL('image/jpeg',quality);
      if(result.length<=23+4*Math.floor(limit/3))return result;
    }
    throw Error('Слишком большое фото.');
  } finally { URL.revokeObjectURL(url); }
}
export {themes,examples,detectTheme,yakutskNow,fullDate,when,groupLink};
