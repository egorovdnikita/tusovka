import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {gunzipSync,gzipSync} from 'node:zlib';
import {directory,searchCity,districtFor,findPoint,nearestHouse,pinLabel,withinCity,cityData} from '../src/city.mjs';
import {placement} from '../src/location.mjs';

const base='.data/reg/web/';
const files=Object.fromEntries(readdirSync(base).map(f=>[f,readFileSync(base+f,'utf8')]));
const upload=JSON.stringify({action:'deploy',sha:'0'.repeat(40),files});
assert(Buffer.byteLength(upload)<8*1024**2&&gzipSync(upload).length<4*1024**2);
const decode=bytes=>JSON.parse(gunzipSync(Buffer.from(bytes,'base64')));
const [,catalog,map]=files['live.php'].match(/'cityCatalog'\?'([\w+/=]+)':'([\w+/=]+)'/);
const data=decode(catalog),layers=decode(map),city=directory(data);
assert.equal(data.streets.length,1126);
assert.equal(data.streets.length,data.houses.length);
assert.equal(data.houses.flat().length,49255);
assert.equal(layers.length,8);
assert(layers.every(layer=>layer.length&&layer.every(([name,...points])=>typeof name==='string'&&
  points.length>=4&&points.length%2===0&&points.every(Number.isInteger))));
assert.equal(city.regions.length,8);
const results=query=>searchCity(city,query,'all');
const first=query=>results(query)[0];
assert.deepEqual(results(''),[]);
assert.deepEqual(results('НетТакогоАдреса'),[]);
assert.equal(first('Кулаков').street,true);
for(const raw of ['Кулаковского 42','Кулаковского, д. 42','ул. Кулаковского 42','Якутск, улица Кулаковского, 42']){
  const {value,point}=first(raw);
  assert.equal(value,'улица Кулаковского, 42');
  assert.equal(placement(value).community,'svfu');
  assert.deepEqual(findPoint(city,value),point);
  assert.equal(districtFor(city,point),'october');
  assert.equal(withinCity(city,point),true);
  assert.equal(nearestHouse(city,point),value);
  assert.equal(pinLabel(city,value,point,{...point,lat:point.lat+.0001},true),value);
  assert.notEqual(pinLabel(city,value,point,{...point,lat:point.lat+.01},true),value);
}
assert.equal(first('Кулаковского 42/1').value,'улица Кулаковского, 42/1');
assert.equal(first('50 лет Советской Армии 23').value,'улица 50 лет Советской Армии, 23');
assert.equal(first('пр-т Ленина 5 к. 1').value,'проспект Ленина, 5 к. 1');
assert.equal(placement(first('Ленина 5').value).community,'ypk');
assert.equal(placement(first('ул. Ленина 5').value).community,'all');
assert.equal(findPoint(city,'улица Ленина, 5'),null);
assert.equal(withinCity(city,{lat:61.78,lng:129.4}),false);
assert.equal(first('ГУК').name,'Главный учебный корпус СВФУ');
assert.equal(first('ЯМК').name,'Якутский медицинский колледж');
assert.equal(first('улица Кулаковского, 42/1').point,null);
assert.equal(pinLabel(city,'улица Кулаковского, 42/1',null,first('Кулаковского 42').point,true),'улица Кулаковского, 42/1');

const original=globalThis.fetch;
let requests=0;
try{
  globalThis.fetch=async (url,init)=>{
    assert.equal(url,'/board.php');
    assert.equal(init.credentials,'omit');
    assert.deepEqual(JSON.parse(init.body),{op:'cityCatalog'});
    if(++requests===1)return new Response(null,{status:503});
    return Response.json(data);
  };
  await assert.rejects(cityData('cityCatalog'));
  const [a,b]=await Promise.all([cityData('cityCatalog'),cityData('cityCatalog')]);
  assert.equal(a,b);
  assert.equal(requests,2);
}finally{globalThis.fetch=original;}
console.log('Карта Якутска, адреса, районы, подсказки, повтор загрузки и размер выпуска проверены');
