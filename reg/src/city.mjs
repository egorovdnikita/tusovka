import {formatPlace,suggestPlaces,matchPlace} from './location.mjs';

const requests=new Map();
export function cityData(op){
  if(!requests.has(op)){
    const request=fetch('/board.php',{method:'POST',credentials:'omit',redirect:'error',
      signal:AbortSignal.timeout(20000),headers:{'Content-Type':'application/json'},body:JSON.stringify({op})})
      .then(async response=>{
        if(!response.ok)throw Error('Недоступны данные карты');
        const data=await response.json();
        return op==='cityCatalog'?directory(data):data;
      }).catch(error=>{requests.delete(op);throw error;});
    requests.set(op,request);
  }
  return requests.get(op);
}

// В открытой выгрузке OSM координаты записаны в стотысячных градуса относительно центра.
export const fromXY=(x,y)=>({lng:(12970000+x)/1e5,lat:(6203000+y)/1e5});
export const toXY=p=>[(p.lng-129.7)*1e5,(p.lat-62.03)*1e5];
function contains([x,y],path){
  let inside=false;
  for(let i=0,j=path.length-1;i<path.length;j=i++){
    const [ax,ay]=path[i],[bx,by]=path[j];
    if((ay>y)!==(by>y)&&x<ax+(bx-ax)*(y-ay)/(by-ay))inside=!inside;
  }
  return inside;
}
export const withinCity=(city,point)=>contains(toXY(point),city.osm.city);
export function districtFor(city,point){
  if(!city||!point)return null;
  const xy=toXY(point);
  const matches=city.regions.filter(([,paths])=>paths.some(path=>contains(xy,path)));
  return matches.length===1?matches[0][0]:null;
}

const forms=new Map([['ул','улица'],['просп','проспект'],['пр','проспект'],['пер','переулок'],
  ['ш','шоссе'],['пл','площадь'],['пр-д','проезд'],['мкр','микрорайон']]);
function clean(value){
  return value.toLowerCase().replaceAll('ё','е').replace(/пр-т(?=[ .]|$)/gu,'проспект')
    .replace(/([а-я])(?=\d)/gu,'$1 ').replace(/[^а-яa-z0-9өһҕүң/]+/gu,' ').trim()
    .replace(/^(?:г )?якутск(?: |$)/u,'').split(' ').map(w=>forms.get(w)||w).join(' ');
}
const numberKey=s=>clean(s).replace(/^(?:дом|д) /,'').replaceAll(' ','');
const streetKey=s=>clean(s).split(' ').sort().join(' ');
const key=(street,number)=>streetKey(street)+'|'+numberKey(number);
const distance=(x,y,a,b)=>Math.hypot((x-a)*.5226,(y-b)*1.1132);
function locate(index,street,number){
  const p=index.get(key(street,number));
  return p?fromXY(...p):null;
}
function lookup(houses,raw){
  const [a,b,extra]=raw.split(/,\s*(?=\d)/u);
  if(extra)return null;
  if(b)return locate(houses,a,b);
  const pair=raw.match(/^(.+?)\s+(?:д(?:ом)?\.?\s*)?(\d[\dа-яa-z/ -]*)$/iu);
  return pair?locate(houses,pair[1],pair[2]):null;
}
export function directory({osm,streets,houses}){
  const points=new Map(),roads=new Map(),entries=new Map();
  const add=(name,numbers=[])=>{
    const id=streetKey(name);
    if(!entries.has(id))entries.set(id,{name,words:clean(name).split(' '),numbers:new Set(numbers)});
    return entries.get(id);
  };
  streets.forEach((name,i)=>add(name,houses[i]));
  for(const [street,x,y] of osm.roads)roads.set(streetKey(street),fromXY(x,y));
  for(const [street,number,x,y] of osm.houses){
    const id=key(street,number),prior=points.get(id);
    // У одноимённых домов в разных частях города нельзя угадать координаты.
    if(!points.has(id))points.set(id,[x,y]);
    else if(prior&&distance(...prior,x,y)>75)points.set(id,null);
    const record=add(street);
    if(!record.keys)record.keys=new Set([...record.numbers].map(numberKey));
    if(!record.keys.has(numberKey(number))){
      record.numbers.add(number);
      record.keys.add(numberKey(number));
    }
  }
  const streetsIndex=[...entries.values()].map(({name,words,numbers})=>({
    name,words,numbers:[...numbers].map(n=>[n,numberKey(n)]),center:roads.get(streetKey(name))
  }));
  return {osm,points,roads,streets:streetsIndex,regions:Object.entries(osm.regions),
    venues:osm.places.map(([name,address,x,y])=>({name,address,words:clean(name+' '+address).split(' '),point:fromXY(x,y)}))};
}
export function findPoint(city,place){
  if(!city||!place)return null;
  const match=matchPlace(place);
  return lookup(city.points,match?.address||place);
}
export function mapCenter(city,place){
  return findPoint(city,place)||city.roads.get(streetKey(place.split(',')[0]))||null;
}
// Небольшая поправка метки к нужному входу сохраняет ранее выбранное здание.
export function pinLabel(city,value,point,target,confirmed){
  const nearby=point&&distance(...toXY(point),...toXY(target))<=60;
  const address=value.trim();
  if(address&&!/^(Рядом|Точка на карте) · /u.test(address)&&(nearby||(!point&&confirmed)))return address;
  const near=nearestHouse(city,target);
  return near?'Рядом · '+near:'Точка на карте · '+target.lat.toFixed(6)+', '+target.lng.toFixed(6);
}
export function nearestHouse(city,point){
  const [px,py]=toXY(point);
  let min=80,label='';
  for(const [street,number,x,y] of city.osm.houses){
    if(Math.abs(x-px)>155||Math.abs(y-py)>73)continue;
    const d=distance(px,py,x,y);
    if(d<min){min=d;label=street+', '+number;}
  }
  return label;
}

const covers=(tokens,words)=>tokens.every(t=>words.some(w=>w.startsWith(t)));
function streetScore(tokens,street){
  if(!tokens.length||!covers(tokens,street.words))return 0;
  return 88+tokens.filter(t=>street.words.includes(t)).length*8-Math.min(12,street.words.length);
}
export function searchCity(city,raw,feed,max=7){
  const query=clean(raw);
  if(!query||query.length<2)return [];
  const tokens=query.split(' '),found=[];
  function offer(name,address,value,score,point,street=false){
    if(value.length>120)return;
    found.push({name,address,value,point,street,score});
  }
  for(const p of suggestPlaces(raw,feed)){
    const alias=p.aliases.some(s=>clean(s)===query)||clean(p.name)===query;
    offer(p.name,p.address,formatPlace(p),alias?121:74,findPoint(city,p.address));
  }
  if(!city)return found.slice(0,max);
  const suffix=query.match(/^(.+?)\s+(\d[\dа-яa-z/]*(?: (?:к|корпус|стр|строение|лит|литера) ?[а-я0-9/]+| [а-я])*)$/iu);
  if(suffix)suffix[1]=suffix[1].replace(/ (дом|д)$/u,'');
  const base=suffix?.[1]?.split(' '),number=suffix?numberKey(suffix[2]):'';
  for(const street of city.streets){
    const score=streetScore(tokens,street);
    const exact=query===street.words.join(' ');
    if(score&&!exact)offer(street.name,'',street.name,score,null,true);
    const rank=exact?score:suffix?streetScore(base,street):0;
    if(!rank)continue;
    if(exact&&!street.numbers.length)offer(street.name,'',street.name,rank,null,false);
    let partial=0;
    for(const [n,id] of street.numbers){
      if(!exact&&!id.startsWith(number))continue;
      const full=!exact&&id===number;
      if(!full&&partial++>=max)continue;
      const value=street.name+', '+n;
      offer(value,'',value,rank+(full?45:12),locate(city.points,street.name,n));
    }
  }
  for(const v of city.venues){
    if(!covers(tokens,v.words))continue;
    offer(v.name,v.address,v.name+(v.address?', '+v.address:''),clean(v.name)===query?82:48,v.point);
  }
  const seen=new Set();
  return found.sort((a,b)=>b.score-a.score).filter(row=>{
    const k=clean(row.value);
    if(seen.has(k))return false;
    seen.add(k);return true;
  }).slice(0,max);
}
