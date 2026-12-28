import test from 'node:test';
import assert from 'node:assert/strict';
import {identity,demoDigits,loadProfile,saveProfile,clearProfile} from '../src/identity.js';
import {matches} from '../src/meetings.mjs';
import {samples,presentExamples} from '../src/samples.js';
import {timing,interestStats} from '../src/experience.mjs';

test('Примеры живут отдельно от встреч сервера и сохраняют время при смене дня',()=>{
  const now=Date.parse('2026-12-31T23:50:00+09:00');
  const demo=samples(now),real=[{id:'real'}];
  assert.equal(new Set(demo.map(x=>x.id)).size,demo.length);
  assert.ok(demo.every(x=>x.sample&&x.id.startsWith('demo-')&&!x.mine&&!x.photo));
  assert.equal(timing(demo[1],now),'Идёт сейчас');
  assert.equal(timing(demo[2],now),'Через 21 мин');
  assert.equal(demo[2].date,'2027-01-01');
  assert.equal(interestStats(demo[0]).count,4);
  assert.equal(presentExamples(real,false,demo),real);
  assert.equal(presentExamples(real,true,demo).length,real.length+demo.length);
  assert.equal(real.length,1);
});

test('В ленте остаются только открытые встречи выбранной категории',()=>{
  const item={listed:true,theme:'study'};
  assert.equal(matches(item,''),true);
  assert.equal(matches(item,'study'),true);
  assert.equal(matches(item,'music'),false);
  assert.equal(matches({...item,listed:false},'study'),false);
});

test('Локальный профиль сохраняет только имя, эмодзи и фото',t=>{
  const saved=new Map();
  const old=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)
  }});
  t.after(()=>{if(old)Object.defineProperty(globalThis,'localStorage',old);else delete globalThis.localStorage;});
  assert.equal(loadProfile(),null);
  assert.equal(identity({name:'  '}),null);
  assert.throws(()=>saveProfile({name:''}));
  saveProfile({name:'  Пример  ',emoji:'🐙',photo:'https://example.com/a.jpg',phone:'ignored',code:'1234',verified:true});
  assert.deepEqual(loadProfile(),{name:'Пример',emoji:'🐙',photo:''});
  assert.doesNotMatch([...saved.values()][0],/phone|code|verified|example.com/);
  clearProfile();
  assert.equal(loadProfile(),null);
});

test('Ссылка на пример ведёт в демо, не превращая его в реальную встречу',async()=>{
  const {storyURL}=await import('../src/story.mjs');
  const [sample]=samples(Date.now());
  assert.equal(storyURL(sample,'https://example.com/#mine'),'https://example.com/#meeting-demo-stories');
  assert.throws(()=>storyURL({...sample,listed:false},'https://example.com/'));
});

test('В поле демо можно вставить номер с префиксом или набрать десять цифр',()=>{
  assert.equal(demoDigits('+7 (000) 000-00-00'),'0000000000');
  assert.equal(demoDigits('8 000 000 00 00'),'0000000000');
  assert.equal(demoDigits('8абв000'),'8000');
  assert.equal(demoDigits('00000000000'),'0000000000');
});
