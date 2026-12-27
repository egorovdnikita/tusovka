import {themes,detectTheme,groupLink,examples,venues,when} from './meetings.mjs';
import {startsAt,designs} from './promotion.mjs';

export const minute=60000, hour=60*minute;
export const localISO=ms=>new Date(ms+9*hour).toISOString();
export const ended=(item,now)=>now>=startsAt(item)+2*hour;
export const occurrence=item=>[item.id,item.date,item.time].join('/');
export function timing(item,now) {
  const mins=Math.ceil((startsAt(item)-now)/minute);
  if(ended(item,now))return 'Завершена';
  if(mins<=0)return 'Идёт сейчас';
  if(mins===60)return 'Через 1 час';
  if(mins<60)return 'Через '+mins+' мин';
  return when(item,false,now);
}
export function symbol(item){
  const title=item.title;
  for(const [pattern,emoji] of [
    [/страшил|ужас/iu,'👻'],[/волейбол/iu,'🏐'],[/футбол/iu,'⚽'],[/хокке/iu,'🏒'],
    [/каток|коньк/iu,'⛸️'],[/бег|пробеж/iu,'🏃'],[/фильм|кино|сериал/iu,'🍿'],
    [/чай/iu,'🍵'],[/гитар/iu,'🎸'],[/шахмат/iu,'♟️'],[/прогул|гулять/iu,'🌳']
  ]) if(pattern.test(title))return emoji;
  return {sport:'🏀',games:'🎲',anime:'🍿',coffee:'☕',music:'🎸',study:'📚',photo:'📷'}[item.theme] || '💬';
}

const placePatterns=[
  ['dorm',/общ(?:аг[аеуи]|ежити[еяи])\s*(?:№\s*)?6\s*[бb]/iu],
  ['twenty',/общ(?:аг[аеуи]|ежити[еяи])\s*(?:№\s*)?20(?!\d)/iu],
  ['gym',/триумф(?:а|ом|е)?/iu], ['main',/гук(?:а|ом|е)?/iu],
  ['hub',/цси/iu],['lab',/улк(?:а|ом|е)?/iu],['library',/нац(?:иональн\S*\s+)?библиотек[аеиу]/iu],
  ['cafe',/кофемат[аеу]?/iu],['hall',/дом[ае]? дружбы народов/iu],['square',/площад[ьи] ленина/iu]
];
// Дату без года переносим на следующий год только после её календарного дня.
function calendarDate(text,today){
  const dates=text.matchAll(/(?<![\d.])(\d{1,2})\.(0[1-9]|1[0-2])(?:\.(\d{4}))?(?!\d)/g);
  for(const match of dates){
    if(!match[3]&&/(?:^|\s)(в|к)\s+$/iu.test(text.slice(0,match.index)))continue;
    const day=match[1].padStart(2,'0'),suffix=match[2]+'-'+day;
    const year=match[3]||Number(today.slice(0,4))+Number(suffix<today.slice(5));
    const date=year+'-'+suffix;
    const stamp=Date.parse(date+'T00:00:00Z');
    if(Number.isFinite(stamp)&&new Date(stamp).toISOString().slice(0,10)===date)return date;
  }
}

export function parseMessage(raw,now=Date.now()){
  const text=raw.trim();
  const local=localISO(now);
  const result={theme:detectTheme(text,'')};
  const clock=text.match(/(?:^|[^\d])(\d{1,2}):(\d\d)(?!\d)/) ||
    text.match(/(?:^|\s)(?:в|к)\s+([01]?\d|2[0-3])(?:\.(\d\d))?(?=\s|[!?,.]|$)/iu) ||
    text.match(/(?:^|[^\d.])(\d{1,2})\.(1[3-9]|[2-5]\d|00)(?![\d.])/);
  const delay=text.match(/через\s+(?:(\d{1,3})\s*)?(час|мин)/iu);
  const day=text.match(/послезавтра|завтра|сегодня/iu)?.[0].toLowerCase();
  if(day)result.date=localISO(now+({сегодня:0,завтра:1,послезавтра:2}[day])*24*hour).slice(0,10);
  if(!day){
    const explicit=calendarDate(text,local.slice(0,10));
    if(explicit)result.date=explicit;
  }
  if(delay){
    const stamp=localISO(now+(Number(delay[1])||1)*(delay[2].toLowerCase()==='час'?hour:minute));
    result.date=stamp.slice(0,10);result.time=stamp.slice(11,16);
  }else if(clock && +clock[1]<24 && +(clock[2]||0)<60){
    result.time=clock[1].padStart(2,'0')+':'+(clock[2]||'00');
    if(!result.date)result.date=localISO(now+(result.time<=local.slice(11,16)?24*hour:0)).slice(0,10);
  }
  for(const [key,pattern] of placePatterns){
    const match=pattern.exec(text);
    if(!match || /[а-яёa-z]/iu.test(text[match.index-1]||'') || /[а-яёa-z0-9]/iu.test(text[match.index+match[0].length]||''))continue;
    result.place=venues[key];break;
  }
  const url=text.match(/(?:https:\/\/)?(?:t\.me|chat\.whatsapp\.com)\/[^\s,!?]+/i)?.[0];
  if(url)result.group=groupLink(url);
  return result;
}
export function fromMessage(raw,now){
  const {group,...details}=parseMessage(raw,now);
  const clean=group?raw.replace(/(?:https:\/\/)?(?:t\.me|chat\.whatsapp\.com)\/[^\s,!?]+/ig,'').trim():raw.trim();
  return {...details,group:group||'',title:clean.slice(0,90),description:clean.length>90?clean:''};
}
export function repeatDraft(item,now) {
  const {title,description,place,group,listed,time,image,host}=item;
  return {title,description,place,group,listed,time,image,host:item.sample?'':host,
    coverId:item.sample && !item.community?item.id:item.coverId,date:localISO(Math.max(startsAt(item),now)+24*hour).slice(0,10)};
}
export function interestStats(item,likes={}) {
  const id=occurrence(item);
  if(Number.isInteger(item.interest))return {id,liked:item.liked,count:item.interest};
  const liked=!!likes[id];
  const base=item.sample?(item.baseCount??(1+examples.findIndex(x=>x.id===item.id)*7%11)):0;
  return {id,liked,count:base+Number(liked)};
}
export function relevance(items,now,{views={},likes={}}={}) {
  function score(item){
    const delta=(startsAt(item)-now)/minute;
    const interest=views[item.theme]||0;
    const popularity=interestStats(item,likes).count;
    return (delta<0 ? -12-delta/2 : delta) - Math.min(18,interest*3) - popularity;
  }
  return [...items].sort((a,b)=>score(a)-score(b));
}

// Без сервера в QR находится слепок основных полей. Личные данные организатора,
// фотографии и ссылки на чаты в него не попадают.
function encode(data) {
  const bytes=new TextEncoder().encode(JSON.stringify(data));
  return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
export function invitation(item){
  return '#invite='+encode([item.title,item.date,item.time,item.place,item.theme,item.design||'plain']);
}
export function readInvitation(hash){
  if(!hash.startsWith('#invite=')||hash.length>2400)return;
  try {
    const bytes=Uint8Array.from(atob(hash.slice(8).replaceAll('-','+').replaceAll('_','/')),s=>s.charCodeAt(0));
    const [title,date,time,place,theme,design]=JSON.parse(new TextDecoder().decode(bytes));
    if(![title,date,time,place,theme,design].every(x=>typeof x==='string')||
      !title.trim()||!place.trim()||title.length>90||place.length>120||
      !/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)||
      !Number.isFinite(startsAt({date,time}))||!Object.hasOwn(themes,theme)||!Object.hasOwn(designs,design))return;
    return {id:'invite-'+hash.slice(8),snapshot:true,title,date,time,place,theme,design,listed:false,
      group:'',description:''};
  } catch{return;}
}
