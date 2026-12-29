import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {directory,findPoint,searchCity,pinLabel} from '../src/city.mjs';
import {formatPlace,matchPlace,suggestPlaces} from '../src/location.mjs';
import {places} from '../src/places.mjs';
import {inCommunity,publicationFeed,schools} from '../src/communities.mjs';

// Поиск работает по тем же локальным выгрузкам, что и сборка.
const read=name=>readFileSync(new URL('../geo/'+name,import.meta.url));
const osm=JSON.parse(gunzipSync(read('catalog.json.gz')));
const city=directory({osm,streets:JSON.parse(read('streets.json')),houses:JSON.parse(read('houses.json'))});
for(const item of places){
  const result=searchCity(city,item.name,'svfu',40).find(r=>r.value===formatPlace(item));
  assert.ok(result,item.name);
  assert.deepEqual(result.point,findPoint(city,item.address),item.name);
  for(const key of ['school','community','autoSchool','district'])assert.ok(!Object.hasOwn(result,key),item.name);
}

// Адрес, даже точный, не определяет ленту. В одном корпусе бывают разные заведения.
const first=q=>searchCity(city,q,'agatu')[0];
const guk=first('ГУК');
const law=first('ЮК СВФУ');
assert.notEqual(guk.value,law.value);
assert.deepEqual(guk.point,law.point);
assert.deepEqual(guk.point,findPoint(city,'улица Кулаковского, 42'));
for(const address of ['ул. Кулаковского, 42','ул. Дежнёва, 16','Сергеляхское шоссе, 3-й км, 3']){
  assert.equal(matchPlace(address),undefined,address);
}
for(const {id} of schools)assert.deepEqual(publicationFeed({school:id}),{community:id,district:null});
for(const profile of [null,{},guk,{school:null},{school:'all'},{school:'gubin'},{school:'unknown'}]){
  assert.throws(()=>publicationFeed(profile),{code:'school'});
}
for(const result of [guk,law,first('Кулаковского 42'),first('пр-т Ленина 5'),first('КТУ АГАТУ')]){
  const meeting={place:result.value,point:result.point,...publicationFeed({school:'agatu'})};
  assert.equal(inCommunity(meeting,'agatu'),true);
  assert.equal(inCommunity(meeting,'svfu'),false);
}
assert.equal(searchCity(null,'ЮК СВФУ','agatu')[0].value,law.value);
assert.equal(first('Ойунского 27/2').value,'улица Ойунского, 27/2');
assert.equal(first('Сергеляхское шоссе 3 км 3').value,'шоссе Сергеляхское 3 км, 3');
assert.equal(first('Лермонтова 40').value,'улица Лермонтова, 40');
assert.equal(first('Орджоникидзе 4').value,'улица Орджоникидзе, 4');

// При установке метки без названия показываем ближайший дом. Дубликаты в OSM не геокодируем.
assert.equal(pinLabel(city,'',null,guk.point,false),'Рядом · улица Кулаковского, 42');
const duplicate=directory({osm:{...osm,houses:[...osm.houses,['улица Кулаковского','42',0,0]]},streets:[],houses:[]});
assert.equal(findPoint(duplicate,'улица Кулаковского, 42'),null);
assert.equal(findPoint(duplicate,guk.value),null);

assert.deepEqual(suggestPlaces('Октябрьский'),[]);
assert.deepEqual(suggestPlaces('Гагаринский'),[]);
assert.deepEqual(suggestPlaces('Центральный').map(p=>p.id),['park']);
assert.deepEqual(suggestPlaces('','center'),suggestPlaces('','all'));
assert.equal(suggestPlaces('','agatu')[0].community,'agatu');
console.log('Проверены поиск учебных заведений, общие корпуса, метка и независимость ленты от адреса');
