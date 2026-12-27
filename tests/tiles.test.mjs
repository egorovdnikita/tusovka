import test from 'node:test';
import assert from 'node:assert/strict';
import {tilePoint,createTileQueue,tilesConfig,tileMode,tileRequest,visibleTiles,tileRect,mockTile} from '../src/tiles.mjs';
import {offset,placesOf,markers} from '../src/discovery.mjs';
import {pickPoint} from '../src/meetings.mjs';

const view={center:[129.732,62.027],zoom:13};
const frame={view,w:390,h:844,top:144,bottom:186,scale:1};
test('Тайлы · режим Яндекса только локально, без ключа в параметрах',()=>{
  const origin='http://127.0.0.1:4175/';
  assert.equal(tileMode(origin+'?map=tiles-test#map',false),'mock');
  assert.equal(tileMode(origin+'?map=tiles-error',false),'error');
  for(const url of [origin+'?map=2gis',origin+'?map=live',origin+'?map=tiles-test&map=live','https://example.web.app/?map=tiles-test',
    'https://127.0.0.1.example.com/?map=tiles-test'])assert.equal(tileMode(url,false),'off');
  assert.equal(tileMode(origin+'?map=tiles-test',true),'off');
  assert.equal(tileMode(origin+'?map=yandex',false),'yandex');
  assert.equal(tileMode(origin,false),'yandex');
  assert.equal(tileMode(origin+'?map=yandex',true),'off');
  assert.equal(tileMode('https://example.web.app/?map=yandex',false),'off');
  assert.equal(tilesConfig.privateLayer,false);
  assert.equal(tilesConfig.localPicker,true);
  assert.ok(Object.isFrozen(tilesConfig));
});
test('Тайлы · запрос содержит только индексы, язык, тип карты и сферическую проекцию',()=>{
  const tile={x:1,y:2,z:4};
  const request=tileRequest({...tile,id:'private',title:'Личная встреча',point:view.center,actor:'author',host:'example.com'});
  assert.deepEqual(request,{endpoint:'https://tiles.api-maps.yandex.ru/v1/tiles/',
    params:{...tile,lang:'ru_RU',projection:'web_mercator',l:'map'}});
  assert.match(mockTile(request,'mock'),/^data:image\/svg\+xml/);
  for(const mode of ['live','error','off'])assert.throws(()=>mockTile(request,mode));
  for(const change of [{x:-1},{x:16},{y:1.1},{y:16},{z:21},{x:'1'},{z:Infinity}])
    assert.throws(()=>tileRequest({...tile,...change}));
});
test('Тайлы · точка над правильным пикселем при смещении панели и дробном масштабе',()=>{
  // Проверяем проекцию обратным пересчётом границ тайла, без обращения к картам.
  for(const [w,h,scale,zoom] of [[320,640,1,10],[390,844,1,14.3],[1920,1080,2,15.7],[1440,900,1.5,17]]){
    const camera={...view,zoom};
    const tiles=visibleTiles({...frame,w,h,scale,view:camera});
    assert.ok(tiles.length>0&&tiles.length<=64);
    assert.equal(new Set(tiles.map(t=>t.id)).size,tiles.length);
    for(const tile of tiles){
      const n=2**tile.z;
      const corner=[tile.x/n*360-180,Math.atan(Math.sinh(Math.PI*(1-2*tile.y/n)))*180/Math.PI];
      const [dx,dy]=offset(corner,camera);
      assert.ok(Math.abs(tile.left-(dx*scale+w/2))<1e-5);
      assert.ok(Math.abs(tile.top-(dy*scale+(h+frame.top-frame.bottom)/2))<1e-5);
    }
    for(const [x,y] of [[0,0],[w-1,0],[0,h-1],[w-1,h-1],[w/2,h/2]])
      assert.equal(tiles.filter(t=>t.left<=x&&t.left+t.size>x&&t.top<=y&&t.top+t.size>y).length,1);
    const point=pickPoint(camera.center,zoom,12,-8);
    const [pin]=markers(placesOf([{place:'Пример',listed:true,point}]),camera,w,h,{...frame,scale});
    assert.ok(Math.abs(pin.x-w/2-12*scale)<.2);
    assert.ok(Math.abs(pin.y-(h+frame.top-frame.bottom)/2+8*scale)<.2);
  }
});
test('Тайлы · закрытая встреча не влияет на метки и набор запрашиваемых фрагментов',()=>{
  const item={title:'Пример',place:'Пример',listed:true,point:view.center};
  const secret={...item,listed:false,point:[129.75,62.06]};
  assert.deepEqual(placesOf([item,secret]),placesOf([item]));
  assert.deepEqual(visibleTiles({...frame,items:[item,secret]}).map(tileRequest),visibleTiles(frame).map(tileRequest));
  for(const change of [{scale:0},{w:NaN},{view:{...view,center:[0,90]}},{w:100000,h:100000}])
    assert.deepEqual(visibleTiles({...frame,...change}),[]);
});

test('Тайлы · не больше 20 стартов за секунду во вкладке, отмена старой области и остановка при ошибке',t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:0});
  const schedule=createTileQueue({clock:Date.now});
  const calls=[];
  const stop=schedule(Array.from({length:30},(_,i)=>i),id=>calls.push([id,Date.now()]),assert.fail);
  t.mock.timers.tick(0);
  for(let i=0;i<19;i++)t.mock.timers.tick(50);
  t.mock.timers.tick(49);
  assert.equal(calls.length,20);
  stop();
  let failed=false;
  schedule(['new','error','unused'],id=>{
    calls.push([id,Date.now()]);
    if(id==='error')throw Error('Сбой');
  },()=>failed=true);
  t.mock.timers.tick(1);
  t.mock.timers.tick(50);
  t.mock.timers.tick(1000);
  assert.deepEqual(calls.slice(20),[['new',1000],['error',1050]]);
  assert.ok(failed);
});

test('Клик · D3 Geo возвращает координату под пикселем на тайле Web Mercator',()=>{
  const rect={left:10.5,top:119.75,width:358,height:193};
  for(const dpr of [1,2])for(const zoom of [10.65,11,13.5,17]){
    const camera={...view,zoom};
    const tiles=visibleTiles({...frame,dpr,w:rect.width,h:rect.height,view:camera,top:0,bottom:0});
    for(const [x,y] of [[0,0],[12,73],[179,96.5],[357,192]]){
      const p=tilePoint(camera,rect,x+rect.left,y+rect.top);
      const t=tiles.find(t=>x>=t.left&&x<t.left+t.size&&y>=t.top&&y<t.top+t.size);
      const u=(t.x+(x-t.left)/t.size)/2**t.z;
      const v=(t.y+(y-t.top)/t.size)/2**t.z;
      assert.deepEqual(p,[360*u-180,Math.atan(Math.sinh(Math.PI*(1-2*v)))*180/Math.PI].map(n=>+n.toFixed(6)));
    }
  }
  for(const [x,y] of [[10,125],[30,119],[NaN,125],[368.5,220],[30,312.75]])
    assert.equal(tilePoint(view,rect,x,y),null);
  for(const invalid of [{zoom:20},{zoom:NaN},{center:[0,90]}])
    assert.equal(tilePoint({...view,...invalid},rect,40,140),null);
});

test('Тайлы · плотность источника учитывает экран, масштаб камеры и размер контейнера',()=>{
  for(const [w,h,scale,zoom,z] of [[390,844,1,13,13],[358,193,1,10.65,11],[1440,900,1.5,13,14],[1920,1080,2,11,12]]){
    for(const dpr of [1,2]){
      const tiles=visibleTiles({...frame,w,h,scale,view:{...view,zoom},dpr});
      assert.ok(tiles.length>0&&tiles.length<=192);
      for(const t of tiles){
        assert.equal(t.z,z+dpr-1);
        assert.ok(t.size*dpr<=256&&t.size*dpr>128);
        assert.equal(t.size*2**t.z,256*scale*2**zoom);
      }
    }
  }
  for(const dpr of [NaN,0,-1,Infinity])assert.deepEqual(visibleTiles({...frame,dpr}),[]);
  assert.deepEqual(visibleTiles({...frame,dpr:3}),visibleTiles({...frame,dpr:2}));
});

test('Тайлы · стыки на физических пикселях без зазоров, дрейфа меток и накопления округления',()=>{
  for(const dpr of [1,1.25,1.5,2])for(const zoom of [10.65,13,13.25,15.7,17]){
    const camera={center:pickPoint(view.center,zoom,29.42,-36.19),zoom};
    const f={...frame,view:camera,dpr,w:1243,h:791,scale:1243/960};
    const tiles=visibleTiles(f);
    const rects=new Map(tiles.map(t=>[t.id,tileRect(t,dpr)]));
    assert.ok(tiles.length&&tiles.length<=192);
    for(const t of tiles){
      const r=rects.get(t.id);
      for(const value of Object.values(r))assert.ok(Math.abs(value*dpr-Math.round(value*dpr))<1e-8);
      const east=rects.get([t.z,t.x+1,t.y].join('/')),south=rects.get([t.z,t.x,t.y+1].join('/'));
      if(east)assert.ok(Math.abs(r.left+r.width-east.left)<1e-8);
      if(south)assert.ok(Math.abs(r.top+r.height-south.top)<1e-8);
    }
    const point=pickPoint(camera.center,zoom,33.5,26.7);
    const [pin]=markers(placesOf([{place:'Тест',point,listed:true}]),camera,f.w,f.h,f);
    const n=2**tiles[0].z;
    const u=n*(point[0]+180)/360,v=n*(1-Math.asinh(Math.tan(point[1]*Math.PI/180))/Math.PI)/2;
    const r=rects.get([tiles[0].z,Math.floor(u),Math.floor(v)].join('/'));
    assert.ok(Math.abs(pin.x-r.left-(u%1)*r.width)*dpr<=.50001);
    assert.ok(Math.abs(pin.y-r.top-(v%1)*r.height)*dpr<=.50001);
  }
});

test('Тайлы · при пределе детализации сохраняем охват и не меняем уровень от сдвига',()=>{
  for(const [w,h,scale,zoom] of [[1920,1080,2,17],[1920,1080,2,11.2],[3840,2160,4,11]]){
    const levels=new Set();
    for(const dx of [0,12,82,247]){
      const camera={center:pickPoint(view.center,zoom,dx,0),zoom};
      const tiles=visibleTiles({...frame,view:camera,w,h,scale,dpr:2});
      assert.ok(tiles.length>0&&tiles.length<=192);
      assert.ok(tiles.every(t=>t.z<=17));
      if(zoom===17)assert.equal(tiles[0].z,17);
      levels.add(tiles[0].z);
      for(const [x,y] of [[0,0],[w-1,h-1],[w/2,h/2]])
        assert.equal(tiles.filter(t=>t.left<=x&&t.left+t.size>x&&t.top<=y&&t.top+t.size>y).length,1);
    }
    assert.equal(levels.size,1);
  }
});
