import test from 'node:test';
import assert from 'node:assert/strict';
import {standard,quote,offers,applyChoice,activeUntil,rankFeed} from '../src/promotion.mjs';
import {matches,saveCreated,loadCreated} from '../src/meetings.mjs';

const hour=3600000;
const now=Date.parse('2026-12-26T17:00+09:00');
const event={id:'a',date:'2026-12-28',time:'18:00',listed:true,title:'Вечер',place:'ГУК',theme:'other',group:''};
const choice={design:'aurora',hours:6};
const boost=applyChoice(event,choice,now);

test('Базовая встреча бесплатна, стиль стоит 29 ₽ и не влияет на место',()=>{
  assert.equal(quote(event,standard,now).price,0);
  assert.equal(quote(event,{design:'frost'},now).price,29);
  const styled=applyChoice(event,{design:'frost'},now);
  assert.equal(activeUntil(styled,now),0);
  assert.deepEqual(rankFeed([event,styled],now),[event,styled]);
  assert.equal(quote(event,{design:'unknown',hours:-1},now).price,0);
});
test('Оба тарифа включают стиль, смена стиля не продлевает продвижение',()=>{
  assert.deepEqual(offers(event,now),[6,24]);
  assert.equal(quote(event,choice,now).price,49);
  assert.equal(quote(event,{...choice,hours:24},now).price,99);
  const changed=applyChoice(boost,{design:'rhythm',hours:24},now+hour);
  assert.equal(changed.design,'rhythm');
  assert.equal(quote(boost,choice,now+hour).price,0);
  assert.equal(changed.promotedUntil,now+6*hour);
  assert.equal(activeUntil(changed,now+6*hour),0);
  assert.equal(quote(changed,{design:'sunset'},now+6*hour).price,0);
});
test('Закрытая встреча не продвигается и не попадает в выдачу',()=>{
  const privateItem={...event,listed:false};
  const result=applyChoice(privateItem,choice,now);
  assert.equal(result.promotedUntil,0);
  assert.equal(result.design,'aurora');
  assert.equal(quote(privateItem,choice,now).price,29);
  assert.equal(matches(result,'',''),false);
  assert.deepEqual(offers(privateItem,now),[]);
});
test('Время Якутска ограничивает срок, при скором начале нет тарифа на сутки',()=>{
  const soon={...event,date:'2026-12-26'};
  assert.deepEqual(offers(soon,now),[6]);
  assert.equal(quote(soon,choice,now).until,now+hour);
  assert.deepEqual(offers(soon,now+hour),[]);
  assert.equal(quote(soon,{design:'plain',hours:6},now+hour).price,0);
});
test('Свежая встреча выше примера, между закреплениями пять обычных, дубликатов нет',()=>{
  const free=Array.from({length:7},(_,i)=>({...event,id:'free'+i}));
  const sample={...boost,id:'example',sample:true,promotedAt:now+1000};
  const items=[...free,sample,boost];
  const ranked=rankFeed(items,now+2000);
  assert.deepEqual(ranked,[boost,...free.slice(0,5),sample,...free.slice(5)]);
  assert.deepEqual(rankFeed(items,now+6*hour),items);
});
test('Срок и стиль сохраняются после перезагрузки вместе с обычными встречами',t=>{
  let data;
  globalThis.localStorage={setItem(_,v){data=v;},getItem(){return data;}};
  t.after(()=>delete globalThis.localStorage);
  assert.ok(saveCreated([boost,{...event,id:'legacy'}]));
  const [saved,legacy]=loadCreated();
  assert.equal(saved.design,'aurora');
  assert.equal(activeUntil(saved,now),now+6*hour);
  assert.equal(quote(legacy,standard,now).price,0);
});

test('Обычная правка после истечения показа не продлевает топ, явный выбор запускает новый',async()=>{
  const {freeAppearance}=await import('../src/validation.mjs');
  const first={...event,...freeAppearance(event,choice,now)};
  const end=first.promotedUntil;
  assert.equal(freeAppearance(event,choice,end-1,first).promotedUntil,end);
  assert.deepEqual(freeAppearance(event,choice,end,first),{design:choice.design});
  assert.equal(freeAppearance(event,{...choice,renew:true},end,first).promotedUntil,end+6*hour);
  assert.throws(()=>freeAppearance(event,{...choice,renew:1},end,first));
});

test('Предпросмотр и сохранение совпадают при переносе и закрытии встречи',async()=>{
  const {freePlan}=await import('../src/promotion.mjs');
  const {freeAppearance}=await import('../src/validation.mjs');
  const selected={design:'frost',hours:24};
  const original={...event,...freeAppearance(event,selected,now)};
  const earlier={...event,date:'2026-12-26',time:'18:15'};
  const plan=freePlan(earlier,selected,now,original);
  assert.equal(plan.hours,24);
  assert.equal(plan.until,now+75*60000);
  assert.equal(freeAppearance(earlier,selected,now,original).promotedUntil,plan.until);
  assert.equal(freePlan({...earlier,listed:false},selected,now,original).hours,0);
  assert.equal(freePlan(event,selected,original.promotedUntil,original).hours,0);
});
