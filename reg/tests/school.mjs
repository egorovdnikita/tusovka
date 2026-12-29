import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {directory,findPoint,searchCity,pinLabel} from '../src/city.mjs';
import {formatPlace,schoolForAddress,suggestPlaces} from '../src/location.mjs';
import {places} from '../src/places.mjs';

// Читаем те же локальные выгрузки, что и сборка. Сервер и сеть не нужны.
const read=name=>readFileSync(new URL('../geo/'+name,import.meta.url));
const osm=JSON.parse(gunzipSync(read('catalog.json.gz')));
const city=directory({osm,streets:JSON.parse(read('streets.json')),houses:JSON.parse(read('houses.json'))});
const school=(place,point)=>schoolForAddress(city,place,point);
for(const item of places){
  const expected=item.community||'all';
  const shared={law:'svfu',ktu:'agatu',yaepi:'all',yagk:'all',fek:'all'};
  const byAddress=item.address==='ул. Дежнёва, 16'?'all':(shared[item.id]||expected);
  assert.equal(school(item.address),byAddress,item.address);
  assert.equal(school(formatPlace(item)),expected,item.name);
  assert.equal(schoolForAddress(null,formatPlace(item)),expected,item.name);
  if(item.community){
    const result=searchCity(city,item.name,'svfu',40).find(r=>r.value===formatPlace(item));
    assert.ok(result,item.name);
    assert.equal(school(result.value,result.point),item.community,result.name);
  }
}

for(const [id,addresses] of Object.entries({
  svfu:['Кулаковского 42','г. Якутск, ул.Кулаковского, д.42','ЦСИ, улица Кулаковского, дом №42',
    'ГУК СВФУ, Кулаковского ул., 42','Ойунского 27 / 2','Ул. Каландаришвили, д. 17, блок Б'],
  agatu:['Сергеляхское шоссе 3 км, 3','шоссе Сергеляхское 3 км, 3','Сергеляхское ш., 3-й километр, д. 3'],
  aguikki:['Орджоникидзе, 4','АГИКИ, ул. Орджоникидзе, 4'],
  ypk:['пр-т Ленина, 5','пр. Ленина д5','Ленина пр-кт, д. 5','ЯПК, просп. Ленина, 5'],
  ymk:['Якутск, ул. Лермонтова, 40','Лермонтова, 40','ЯМК, Лермонтова, 40']
})){
  for(const text of addresses)assert.equal(school(text),id,text);
}

// Несколько совпадений у названия места не важны, если подтверждён один и тот же вуз.
for(const [query,expected] of [['ГУК','svfu'],['Ойунского 27/2','svfu'],['Сергеляхское шоссе 3 км 3','agatu'],
    ['Лермонтова 40','ymk'],['пр-т Ленина 5','ypk'],['Орджоникидзе 4','aguikki']]){
  const result=searchCity(city,query,'all')[0];
  assert.equal(school(result.value,result.point),expected,result.value);
  assert.equal(school('',result.point),expected,result.value);
}
const named=city.venues.find(v=>v.name==='Главный учебный корпус'&&v.address);
assert.equal(school(named.name+', '+named.address,named.point),'svfu');
const unrelated=city.venues.find(v=>v.name==='АГАТУ'&&v.address.includes('Чайковского'));
assert.equal(school(unrelated.name+', '+unrelated.address,unrelated.point),'all');

for(const raw of ['','ГУК','ЯПК','СВФУ','АГАТУ','Кулаковского','Кулаковского 4','Кулаковского 42/1',
  'Кулаковского 42К','Кулаковского 42 к. 1','Кулаковского 42 кв. 10','Кулаковского 42, Лермонтова 40',
  'Якутск, проспект Кулаковского, 42','ЯМК, ул. Кулаковского, 42','Каландаришвили 17','Каландаришвили 17, блок А',
  'Ойунского 27','Ойунского 27 к. 2','Ойунского 27/2 к. 1','Сергеляхское шоссе 3','Сергеляхское шоссе 3 км, 3/2',
  'Орджоникидзе 4Д','ул. Ленина, 5','Ленина 5','пр-т Ленина 5/1','пр-т Ленина, 5 к. 1','пр-т Ленина, 5/2',
  'Лермонтова, 40а','Город, улица Лермонтова, 40','Рядом · улица Кулаковского, 42']){
  assert.equal(school(raw),'all',raw);
}

const guk=findPoint(city,'улица Кулаковского, 42');
const close={...guk,lat:guk.lat+.0001},far={...guk,lat:guk.lat+.0003};
assert.equal(school(pinLabel(city,'',null,close,false),close),'svfu');
assert.equal(school(pinLabel(city,'',null,far,false),far),'all');
assert.equal(school('Точка на карте · 62.019770, 129.709350',guk),'svfu');
assert.equal(school('ул. Кулаковского, 42/1',guk),'all');
assert.equal(school('проспект Ленина, 5',guk),'all');
assert.equal(school('Кулаковского 42',{...guk,lat:NaN}),'all');
assert.equal(school('',{...guk,lng:String(guk.lng)}),'all');
assert.equal(school('',findPoint(city,'улица Кулаковского, 42/3')),'all');
// Два удалённых здания с одним и тем же адресом в OSM.
const duplicate=directory({osm:{...osm,houses:[...osm.houses,['улица Кулаковского','42',0,0]]},streets:[],houses:[]});
assert.equal(schoolForAddress(duplicate,'улица Кулаковского, 42'),'all');
assert.equal(schoolForAddress(duplicate,'',guk),'all');

assert.deepEqual(suggestPlaces('Октябрьский'),[]);
assert.deepEqual(suggestPlaces('Гагаринский'),[]);
assert.deepEqual(suggestPlaces('Центральный').map(p=>p.id),['park']);
assert.deepEqual(suggestPlaces('','center'),suggestPlaces('','all'));
assert.equal(suggestPlaces('','agatu')[0].community,'agatu');
console.log('Проверены привязка к вузу и колледжу по адресу и метке, неоднозначные дома и поиск без районов');
