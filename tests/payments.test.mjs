import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {adapter} from './memory-d1.mjs';
import {dashboard} from '../deploy/dashboard.mjs';
import {createWorker} from '../deploy/worker/worker.mjs';
import {digest} from '../deploy/worker/storage.mjs';
import {paymentSandbox} from '../checks/payment-sandbox.mjs';

const site='https://example.web.app',choice={design:'aurora',hours:6};
async function fixture(t,factory=createWorker){
  const sql=new DatabaseSync(':memory:');
  t.after(()=>sql.close());
  sql.exec(dashboard().get('schema.sql'));
  const id=crypto.randomUUID(),actor='visitor:'+crypto.randomUUID();
  const meeting={date:'2030-06-12',time:'20:00',title:'Шахматы',listed:true};
  const start=Date.parse('2030-06-12T20:00:00+09:00');
  let now=start-48*3600000;
  for(const [key,owner] of [['a',actor],['b','visitor:'+crypto.randomUUID()]])
    sql.prepare('INSERT INTO access_grants(token_hash,actor,issued_at,expires) VALUES(?,?,?,?)')
      .run(await digest(key.repeat(64)),owner,now,now+7*86400000);
  sql.prepare('INSERT INTO meetings(id,owner,info,listed,ends,created,duplicate) VALUES(?,?,?,1,?,?,?)')
    .run(id,actor,JSON.stringify(meeting),start+7200000,now,'one');
  const sandbox=paymentSandbox(sql);
  const env={DB:adapter(sql),MODE:'closed-pilot',VISITORS:'enabled',PUBLIC_BOARD:'enabled',SITE_ORIGIN:site,
    PAYMENTS:'yookassa-test',YOOKASSA_SHOP_ID:sandbox.shop,YOOKASSA_SECRET_KEY:'test_local'};
  const calls=[],mock={shop:{},status:{},post:{}};
  const worker=factory({clock:()=>now,paymentFetch:async(url,options)=>{
    const data=await (await sandbox.transport(url,options)).json();
    calls.push({url,key:options.headers['Idempotence-Key'],body:options.body&&JSON.parse(options.body)});
    if(url.endsWith('/me'))return Response.json({...data,...mock.shop});
    if(options.method==='POST'){
      if(mock.timeout)throw Error('Нет ответа');
      mock.onCreate?.();
      return Response.json({...data,...mock.post});
    }
    return Response.json({...data,...mock.status});
  }});
  const path='/api/meetings/'+id+'/promotion';
  async function send(body,key='a',version=1,endpoint=path){
    const headers={Origin:site};
    if(key)headers.Authorization='Bearer '+key.repeat(64);
    if(body)Object.assign(headers,{'Content-Type':'application/json','If-Match':'"'+version+'"'});
    const response=await worker.fetch(new Request('https://api.example.com'+endpoint,{
      headers,method:body?'POST':'GET',body:JSON.stringify(body)
    }),env);
    return {code:response.status,...await response.json()};
  }
  const board=(key='')=>send(undefined,key,1,'/api/board/'+id);
  return {sql,id,env,send,board,calls,mock,advance:ms=>now+=ms,cron:()=>worker.scheduled({},env),
    order:()=>sql.prepare('SELECT * FROM promotion_orders ORDER BY rowid DESC LIMIT 1').get(),
    succeed:()=>mock.status={status:'succeeded',paid:true}};
}

test('Платёж выключен по умолчанию, боевой ключ и обычный магазин не подходят',async t=>{
  const f=await fixture(t);
  f.env.PAYMENTS='disabled';
  assert.equal((await f.send(choice)).code,404);
  assert.equal((await f.board('a')).checkout,undefined);
  f.env.PAYMENTS='yookassa-test';
  f.env.YOOKASSA_SECRET_KEY='invalid';
  assert.equal((await f.send(choice)).code,404);
  assert.equal(f.calls.length,0);
  f.env.YOOKASSA_SECRET_KEY='test_local';
  f.mock.shop.test=false;
  assert.equal((await f.send(choice)).code,503);
  assert.deepEqual(f.calls.map(c=>c.url),['https://api.yookassa.ru/v3/me']);
});

test('Только автор открытой встречи с актуальной версией, без клиентской цены или статуса',async t=>{
  const f=await fixture(t);
  assert.equal((await f.send(choice,'')).code,401);
  assert.equal((await f.send(choice,'b')).code,404);
  assert.equal((await f.send(choice,'a',2)).code,409);
  for(const params of [{amount:1},{paid:true},{hours:12},{design:'constructor'},{design:'plain',hours:0}])
    assert.equal((await f.send({...choice,...params})).code,400);
  f.sql.exec('UPDATE meetings SET listed=0');
  assert.equal((await f.send(choice)).code,404);
  assert.equal(f.calls.length,0);
  assert.equal(f.order(),undefined);
});

for(const [hours,price] of [[0,29],[6,49],[24,99]])test('Серверный тариф '+price+' ₽, повтор не продлевает срок',async t=>{
  const f=await fixture(t);
  const input={...choice,hours};
  const [one,two]=await Promise.all([f.send(input),f.send(input)]);
  assert.equal(one.state,'pending');
  assert.equal(one.url,two.url);
  assert.equal((await f.send({...input,design:'sunset'})).code,409);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM promotion_orders').get().n,1);
  const orders=f.calls.filter(c=>c.body);
  assert.ok(orders.length);
  for(const {body,key} of orders){
    assert.equal(key,f.order().id);
    assert.deepEqual(body.metadata,{order_id:key});
    assert.deepEqual(body.amount,{currency:'RUB',value:price+'.00'});
    assert.equal(body.confirmation.return_url,site+'/#meeting-'+f.id);
    assert.equal(body.capture,true);
  }
  assert.equal((await f.board()).hasDesign,undefined);
  f.succeed();
  assert.equal((await f.send()).state,'applied');
  const saved=f.order();
  assert.equal(saved.until_ms,hours?saved.applied+hours*3600000:0);
  f.advance(60000);
  assert.equal((await f.send()).until,saved.until_ms);
  assert.equal(f.order().applied,saved.applied);
  const guest=await f.board();
  assert.equal(guest.design,'aurora');
  assert.equal(guest.promotedUntil,saved.until_ms);
  for(const field of ['url','payment','owner','checkout','shop','kopecks'])assert.ok(!(field in guest));
  assert.equal((await f.board('a')).checkout,'applied');
});

test('После потери ответа сохраняется ключ, за пределами окна создание останавливается',async t=>{
  const f=await fixture(t);
  f.mock.timeout=true;
  assert.equal((await f.send(choice)).code,503);
  assert.equal((await f.send(choice)).code,503);
  assert.deepEqual(f.calls.filter(c=>c.key).map(c=>c.key),[f.order().id,f.order().id]);
  f.advance(23*3600000);
  assert.equal((await f.send(choice)).state,'review');
  assert.equal(f.calls.length,4);
});

test('Отмена разрешает новую попытку, планировщик подтверждает оплату и снимает показ после возврата',async t=>{
  const f=await fixture(t);
  await f.send(choice);
  const first=f.order().id;
  f.mock.status={status:'canceled',paid:false};
  assert.equal((await f.send()).state,'canceled');
  assert.equal((await f.send(choice)).state,'pending');
  assert.notEqual(f.order().id,first);
  f.succeed();
  await f.cron();
  assert.equal((await f.board()).hasDesign,true);
  f.advance(3600001);
  f.mock.status.refunded_amount={currency:'RUB',value:'49.00'};
  await f.cron();
  assert.equal(f.order().state,'refunded');
  assert.equal((await f.board()).hasDesign,undefined);
});

test('Ответ на создание не подтверждает оплату, ссылка на чужой сайт отбрасывается',async t=>{
  const f=await fixture(t);
  f.mock.post={status:'succeeded',paid:true};
  f.mock.status.confirmation={type:'redirect',confirmation_url:'https://example.com/'};
  const data=await f.send(choice);
  assert.equal(data.state,'pending');
  assert.equal(data.url,undefined);
  assert.equal(f.order().applied,null);
});

test('При выходе во время запроса ссылка на оплату не выдаётся',async t=>{
  const f=await fixture(t);
  f.mock.onCreate=()=>f.sql.exec('UPDATE access_grants SET revoked=1');
  const result=await f.send(choice);
  assert.equal(result.code,401);
  assert.equal(result.url,undefined);
});

test('Не выдаём выделение при несовпадении полей, частичном возврате или неподтверждённом списании',async t=>{
  for(const change of [{test:false},{recipient:{account_id:'0'}},{metadata:{}},{id:'unknown'},
    {amount:{currency:'RUB',value:'1.00'}},{amount:{currency:'USD',value:'49.00'}},
    {refunded_amount:{currency:'RUB',value:'1.00'}},{paid:false},{status:'waiting_for_capture'}]){
    const f=await fixture(t);
    await f.send(choice);
    f.succeed();
    Object.assign(f.mock.status,change);
    assert.equal((await f.send()).state,'review');
    assert.equal(f.order().applied,null);
  }
});

test('Изменение, скрытие, удаление или начало встречи до подтверждения останавливают выдачу',async t=>{
  for(const action of ['UPDATE meetings SET version=2','UPDATE meetings SET blocked=1',
    'UPDATE meetings SET listed=0','DELETE FROM meetings',null]){
    const f=await fixture(t);
    await f.send(choice);
    f.succeed();
    if(action)f.sql.exec(action);
    else f.advance(48*3600000);
    await f.cron();
    assert.equal(f.order().state,'review');
    assert.equal(f.order().applied,null);
  }
});

test('Модуль для Cloudflare ограничивает показ началом встречи и снимает его после правки',async t=>{
  const source=dashboard().get('worker.js')+'\nexport {createWorker};';
  const bundle=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
  const f=await fixture(t,bundle.createWorker);
  f.advance(46*3600000);
  assert.equal((await f.send({...choice,hours:24})).code,400);
  assert.equal((await f.send(choice)).state,'pending');
  f.succeed();
  await f.cron();
  assert.equal(f.order().until_ms-f.order().applied,2*3600000);
  assert.equal((await f.board()).hasDesign,true);
  f.sql.exec('UPDATE meetings SET version=2');
  assert.equal((await f.board()).hasDesign,undefined);
  assert.equal((await f.board('a')).checkout,'available');
});
