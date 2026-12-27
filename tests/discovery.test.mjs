import test from 'node:test';
import assert from 'node:assert/strict';
import {venues, matches, pickPoint} from '../src/meetings.mjs';
import {localPlaces} from '../src/communities.mjs';
import {pickerPoint,pickerCity,localLandmarks,placesOf, markers, campus, overview, offset, pan, zoomAt, between} from '../src/discovery.mjs';

// Семь точек и восемнадцать искусственных событий для проверки группировки.
const examples=['dorm','main','twenty','gym','lab','library','cafe'].flatMap((id,index)=>{
  const [place,point]=venues[id];
  return Array.from({length:[4,7,2,1,2,1,1][index]},(_,i)=>({
    id:id+i,place,point,listed:true,title:'Встреча '+(i+1),theme:index?'sport':'study'
  }));
});

test('На карте только публичные встречи с точкой',()=>{
  const fixture=[...examples,{...examples[0],listed:false},{...examples[0],point:null}];
  const places=placesOf(fixture);
  assert.equal(places.length,7);
  assert.equal(places.flatMap(p=>p.items).length,18);
  assert.equal(places.find(p=>p.name==='Общага 6Б').items.length,4);
  assert.equal(placesOf(fixture.filter(i=>matches(i,'study',''))).flatMap(g=>g.items).length,4);
  assert.equal(placesOf(fixture.filter(i=>matches(i,'','общага 6б встреча 3')))[0].items.length,1);
});
test('Обзор города и студгородка на разных экранах',()=>{
  const places=placesOf(examples);
  for(const [w,h] of [[304,320],[377,426],[414,426],[464,500]]) {
    const pins=markers(places,campus,w,h);
    assert.equal(pins.length,5);
    assert.equal(pins.flatMap(p=>p.items).length,16);
    for(const p of pins){
      assert.ok(p.cx>=45 && p.cx<=w-45 && p.cy>37 && p.cy<h-37);
      assert.ok(!pins.some(q=>p!==q && Math.abs(q.cx-p.cx)<90 && Math.abs(q.cy-p.cy)<80));
    }
    const all=markers(places,overview(places,w,h),w,h);
    assert.equal(new Set(all.flatMap(p=>p.items)).size,18);
  }
});
test('Перемещение по карте согласовано с выбором точки в форме',()=>{
  const point=pickPoint(campus.center,15,-92,51);
  assert.deepEqual(offset(point,campus).map(Math.round),[-92,51]);
  assert.deepEqual(pan(campus,-92,51).center,point);
});

test('Метки не перекрывают поиск и управление на полноэкранной карте',()=>{
  const places=placesOf(examples);
  for(const [w,h] of [[320,560],[393,754],[430,772],[1920,1080]]) {
    const frame={scale:Math.max(1,w/960,h/960),top:122,bottom:w<980?132:216};
    const pins=markers(places,campus,w,h,frame);
    assert.equal(pins.length,5);
    assert.equal(pins.flatMap(p=>p.items).length,16);
    for(const pin of pins) {
      assert.ok(pin.cy-38>=frame.top && pin.cy+38<=h-frame.bottom);
      assert.ok(pin.cx>=45 && pin.cx<=w-45);
    }
    const city=overview(places,w/frame.scale,(h-frame.top-frame.bottom)/frame.scale);
    assert.equal(markers(places,city,w,h,frame).flatMap(p=>p.items).length,18);
  }
});

test('При зуме точка под пальцами остаётся на месте на всём пути',()=>{
  const x=92,y=-125;
  const fixed=pickPoint(campus.center,campus.zoom,x,y);
  for(const zoom of [12,14.4,15,15.2,16.55,17]){
    const next=zoomAt(campus,zoom,x,y);
    for(let i=0;i<=30;i++){
      const frame=between(campus,next,i/30);
      const [dx,dy]=offset(fixed,frame);
      assert.ok(Math.hypot(dx-x,dy-y)<.5);
    }
  }
});

test('Инерция не уводит карту за конечную точку, масштаб ограничен',()=>{
  const next=pan(campus,123,-51);
  let prev=0;
  for(let i=0;i<=24;i++){
    const t=1-(1-i/24)**3;
    const [x,y]=offset(between(campus,next,t).center,campus);
    assert.ok(x>=prev && x<=123.1 && y>=-51.1);
    prev=x;
  }
  assert.equal(zoomAt(campus,21).zoom,17);
  assert.equal(zoomAt(campus,-3).zoom,1);
});

test('Встроенная схема · клик в форме совпадает с точкой общей карты с учётом отступов',()=>{
  for(const width of [264,334,420]){
    const rect={width,height:248,left:32.5,top:162.25};
    for(const [x,y] of [[0,0],[47,-73],[-91,103]]){
      const point=pickerPoint(pickerCity,rect,rect.left+width/2+x,rect.top+124+y);
      const [dx,dy]=offset(point,pickerCity);
      assert.ok(Math.abs(dx-x)<.01&&Math.abs(dy-y)<.01);
    }
    assert.equal(pickerPoint(pickerCity,rect,0,0),null);
    assert.equal(pickerPoint(pickerCity,rect,NaN,200),null);
    assert.equal(pickerPoint(pickerCity,{...rect,width:0},32.5,200),null);
  }
});

test('Встроенная схема · подписи ориентиров не перекрываются и не выходят за рамку',()=>{
  for(const width of [264,334,420]){
    const points=localLandmarks(localPlaces,pickerCity,width,248,pickerCity.center);
    const labels=points.map(p=>p.label).filter(Boolean);
    assert.ok(labels.length>=4);
    for(const a of labels){
      assert.ok(a.left>=0&&a.left+a.width<=width&&a.top>=0&&a.top+18<=248);
      for(const b of labels)if(a!==b)
        assert.ok(a.left+a.width<=b.left||b.left+b.width<=a.left||Math.abs(a.top-b.top)>=18);
    }
  }
});
