import {places} from './places.mjs';
import {schools} from './communities.mjs';

export const formatPlace=point=>point.name+', '+point.address;

// Не геокодируем произвольный ввод. Улица и номер дома должны совпасть целиком.
function normalize(text){
  return text.toLowerCase().replaceAll('ё','е').replace(/[^а-яa-z0-9өһҕүң]+/gu,' ')
    .trim().replace(/^(?:г )?якутск(?: |$)/u,'')
    .replace(/(^| )(?:улица|ул|проспект|просп|пр т|площадь|пл|дом|д)(?= [а-я0-9])/gu,'$1')
    .replace(/ +/g,' ').trim();
}
const catalog=places.map(point=>{
  const terms=[point.name,point.address,...point.aliases].map(normalize);
  return {point,terms,label:normalize(formatPlace(point)),address:normalize(point.address),
    words:terms.join(' ').split(' ')};
});

function streetType(raw){
  const prefix=raw.toLowerCase().trim().replace(/^(?:г\.?\s*)?якутск[, ]+/u,'').split(/[ .,]/)[0];
  if(['улица','ул'].includes(prefix))return 'улица';
  if(['пр-т','проспект','просп','пр'].includes(prefix))return 'проспект';
  if(['пл','площадь'].includes(prefix))return 'площадь';
  return '';
}
function matchesFor(raw){
  const value=normalize(raw),type=streetType(raw);
  return value?catalog.filter(p=>p.label===value||(p.address===value&&(!type||type===streetType(p.point.address)))):[];
}

export function matchPlace(raw){
  const matches=matchesFor(raw);
  return matches.length===1?matches[0].point:undefined;
}

// Несколько организаций могут находиться в одном здании.
function shared(raw,key){
  const matches=matchesFor(raw),value=matches[0]?.point[key];
  return matches.every(p=>p.point[key]===value)?value:undefined;
}

export function suggestPlaces(raw,feed='all'){
  const query=normalize(raw),words=query.split(' ');
  if(!query&&raw.trim()&&!/^(г\.?\s*)?якутск$/iu.test(raw.trim()))return [];
  const score=p=>Number(p.terms.includes(query)||p.label===query)*4+
    Number(p.terms.some(s=>s.startsWith(query)))*2+
    Number(p.point.community===feed);
  const type=streetType(raw);
  return catalog.filter(p=>(!type||type===streetType(p.point.address)||type===streetType(p.point.name))&&
    (!query||words.every(w=>p.words.some(token=>token.startsWith(w)))))
    .sort((a,b)=>score(b)-score(a)).map(p=>p.point);
}

// Для определения вуза нужен точный адрес. Поисковая нормализация стирает тип
// улицы и дробь в номере дома, поэтому здесь не используем совпадение слов.
const streetTypes=new Map([
  ['ул','улица'],['улица','улица'],['проспект','проспект'],['просп','проспект'],
  ['пр-т','проспект'],['пр-кт','проспект'],['пр','проспект'],['ш','шоссе'],['шоссе','шоссе'],
  ['пл','площадь'],['площадь','площадь'],['тракт','тракт']
]);
function addressParts(value){
  const parts=value.toLowerCase().replaceAll('ё','е').trim()
    .replace(/^(?:г\.?\s*)?якутск[,\s]+/u,'')
    .replace(/(\d)(?:-?й)?[ .]*(?:километр|км)(?=[.,\s]|$)/gu,'$1 км')
    .replace(/\s*\/\s*/gu,'/').replace(/[.,№\s]+/gu,' ').trim()
    .replace(/(^| )(?:дом|д) *(?=\d)/gu,'$1')
    .replace(/(\d) *(?:корпус|корп|к) *(\d)/gu,'$1 к $2').split(' ');
  const i=parts.findIndex(word=>streetTypes.has(word));
  const type=i<0?'':streetTypes.get(parts.splice(i,1)[0]);
  return {type,body:parts.join(' ')};
}
const verified=places.filter(p=>p.community).map(p=>({
  ...addressParts(p.address),school:p.community,
  labels:[p.name,...p.aliases,schools.find(s=>s.id===p.community).name].map(normalize)
}));
const schoolIndexes=new WeakMap();
function schoolBuildings(city){
  if(!city?.streets||!city.points)return verified;
  if(schoolIndexes.has(city))return schoolIndexes.get(city);
  const rows=verified.map(row=>({...row}));
  // В ГАР бывают и улица, и проспект с одинаковыми названием и номером дома.
  // Используем те же ключи координат, что и directory в city.mjs.
  for(const {name,words,numbers} of city.streets){
    const {type,body}=addressParts(name);
    const matches=rows.filter(row=>row.body.startsWith(body+' '));
    if(!matches.length)continue;
    const key=[...words].sort().join(' ')+'|';
    for(const [number,id] of numbers){
      const address=body+' '+addressParts(number).body;
      for(const row of matches){
        if(row.body!==address)continue;
        if(type!==row.type)row.needsType=true;
        else{
          const xy=city.points.get(key+id);
          if(xy===null)row.ambiguous=true;
          if(xy)row.xy=xy;
        }
      }
    }
  }
  schoolIndexes.set(city,rows);
  return rows;
}

export function schoolForAddress(city,place,point){
  const buildings=schoolBuildings(city);
  const raw=typeof place==='string'?place.trim():'';
  const nearby=raw.startsWith('Рядом · ');
  const pinOnly=!raw||raw==='Точка на карте'||raw.startsWith('Точка на карте · ');
  let address=nearby?raw.slice('Рядом · '.length):raw;
  let label='';
  // Название из подсказки не служит доказательством само по себе.
  const direct=addressParts(address);
  if(!pinOnly&&address.includes(',')&&!buildings.some(row=>row.body===direct.body)){
    const venue=city?.venues?.find(v=>v.address&&v.name+', '+v.address===address);
    if(venue)address=venue.address;
    else{
      const comma=address.indexOf(','),prefix=normalize(address.slice(0,comma));
      if(prefix&&buildings.some(row=>row.labels.includes(prefix))){
        label=prefix;
        address=address.slice(comma+1);
      }
    }
  }
  const {type,body}=addressParts(address);
  const chosen=new Set();
  for(const row of buildings){
    if((row.ambiguous&&!label)||label&&!row.labels.includes(label))continue;
    if(!pinOnly&&(row.body!==body||(type?row.type!==type:!city||row.needsType)))continue;
    if(pinOnly||nearby||point){
      if(!row.xy||!Number.isFinite(point?.lng)||!Number.isFinite(point?.lat))continue;
      const dx=(point.lng-129.7)*1e5-row.xy[0],dy=(point.lat-62.03)*1e5-row.xy[1];
      // «Рядом» в интерфейсе охватывает 80 м. Для привязки к зданию берём лишь 20 м.
      if(Math.hypot(dx*.5226,dy*1.1132)>20)continue;
    }
    chosen.add(row.school);
  }
  // Для общих корпусов филиал выбирается по названию, адрес без названия относится к вузу.
  if(chosen.has('svfu')&&chosen.has('law'))chosen.delete('law');
  if(chosen.has('agatu')&&chosen.has('ktu'))chosen.delete('ktu');
  return chosen.size===1?[...chosen][0]:'all';
}

export function mapSearch(raw){
  const address=shared(raw,'address');
  return address?'https://yandex.ru/maps/?text='+encodeURIComponent('Якутск, '+address):null;
}
