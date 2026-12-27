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

export const venues = {
  dorm: 'Общага 6Б',
  twenty: 'Общага №20',
  main: 'ГУК',
  hub: 'ЦСИ',
  lab: 'УЛК',
  gym: 'СК «Триумф»',
  library: 'Нацбиблиотека',
  cafe: 'Кофемат',
  hall: 'Дом дружбы народов',
  square: 'Площадь Ленина'
};

const examples = [];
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
      .map(({directions,bring,point,...item}) => ({...item, sample:false,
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
