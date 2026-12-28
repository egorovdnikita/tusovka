import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createServer,request as httpRequest} from 'node:http';
import {once} from 'node:events';
import {faces} from '../src/identity.js';
import {accounts} from '../auth/accounts.mjs';
import {authHandler} from '../auth/server.mjs';
import {smsAero} from '../auth/sms.mjs';

const phone='+79000000000',input={phone,consent:true};
const demo={name:'  Синий  кит  ',emoji:'🐙'};
function fixture(t,options={}){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const inbox=[];
  let time=Date.now();
  const service=accounts({db,pepper:'isolated test fixture, never deploy',dailyLimit:50,now:()=>time,
    send:async(to,code)=>inbox.push({to,code}),...options});
  async function start(data=input,ip='192.0.2.1'){
    const {id}=await service.start(data,ip);
    return {id,code:inbox.at(-1).code};
  }
  return {db,service,start,inbox,advance:n=>time+=n};
}

test('Одноразовое подтверждение, отзыв, повторный вход и редактирование имени',async t=>{
  const {service:s,start,advance,db}=fixture(t);
  const first=await start();
  assert.match(first.code,/^\d{6}$/);
  assert.equal(db.prepare('SELECT count(*) n FROM users').get().n,0);
  const a=s.verify({...first,...demo});
  assert.equal(a.user.name,'Синий кит');
  assert.throws(()=>s.verify(first),{status:410});
  assert.equal(s.current(a.token).user.id,a.user.id);
  assert.throws(()=>s.profile(a.token,{...demo,id:'wrong'}),{status:409});
  s.profile(a.token,{id:a.user.id,name:'Кит'});
  s.logout(a.token);
  assert.equal(s.current(a.token).user,null);
  assert.throws(()=>s.profile(a.token,demo),{status:401});
  advance(48001);
  const b=s.verify({...await start(),name:'Другое имя'});
  assert.equal(b.user.name,'Кит');
  assert.equal(a.user.id,b.user.id);
  assert.notEqual(a.token,b.token);
  advance(7*86400000);
  assert.equal(s.current(b.token).user,null);
});

test('Без имени номер даёт только короткий сеанс, чужой номер не получает профиль',async t=>{
  const {service:s,start,advance}=fixture(t);
  const a=s.verify(await start());
  assert.equal(a.user,null);
  assert.throws(()=>s.profile(a.token,{name:'   '}),{status:400});
  assert.equal(s.profile(a.token,demo).user.emoji,'🐙');
  const b=s.verify(await start({...input,phone:'+79000000001'}));
  assert.equal(b.user,null);
  advance(300001);
  assert.throws(()=>s.profile(b.token,demo),{status:401});
  assert.equal(s.current(a.token).user.name,'Синий кит');
});

test('Лимит попыток, истечение кода, пауза и отзыв предыдущего кода',async t=>{
  const {service:s,start,advance}=fixture(t);
  const first=await start();
  await assert.rejects(start(input,'192.0.2.2'),{status:429,retryAfter:48});
  advance(48000);
  const next=await start();
  assert.throws(()=>s.verify(first),{status:410});
  const wrong=next.code==='000000'?'000001':'000000';
  for(let i=0;i<5;i++)assert.throws(()=>s.verify({...next,code:wrong}),{status:i===4?410:400});
  assert.throws(()=>s.verify(next),{status:410});
  advance(48000);
  const old=await start();
  advance(300001);
  assert.throws(()=>s.verify(old),{status:410});
});

test('Без согласия, с чужим префиксом и при ошибке провайдера вход закрыт',async t=>{
  const {service:s,db}=fixture(t,{send:async()=>{throw Error('upstream');}});
  for(const data of [{phone},{...input,phone:'+77000000000'},{...input,phone:phone+'1'}])
    await assert.rejects(s.start(data,'client'),{status:400});
  await assert.rejects(s.start(input,'client'),{status:503,error:'delivery'});
  for(const table of ['challenges','users','sessions'])assert.equal(db.prepare('SELECT count(*) n FROM '+table).get().n,0);
  await assert.rejects(s.start(input,'client'),{status:429});
});

test('Общий бюджет, лимиты телефона и источника, очистка временных записей',async t=>{
  const {start,advance,service,db}=fixture(t,{dailyLimit:11});
  for(let i=0;i<5;i++){await start();advance(48000);}
  await assert.rejects(start(input,'other'),{status:429});
  for(let i=1;i<=5;i++)await start({...input,phone:'+7900000000'+i});
  const other={...input,phone:'+79000000009'};
  await assert.rejects(start(other),{status:429});
  await start(other,'other');
  await assert.rejects(start({...input,phone:'+79000000008'},'other'),{status:429});
  advance(86400001);service.cleanup();
  assert.equal(db.prepare('SELECT count(*) n FROM sends').get().n,0);
  await start();
});

test('SMS Aero · проверка аккаунта не отправляет код, запрос на отправку не раскрывает данные в URL',async()=>{
  const options={email:'fixture@example.com',apiKey:'dummy',sender:'SMS Aero'};
  assert.throws(()=>smsAero({}));
  const calls=[];
  const api=smsAero(options,async(url,init)=>{
    calls.push(url);
    assert.equal(init.method,'POST');
    assert.equal(init.redirect,'error');
    assert.equal(init.headers.Authorization,'Basic '+Buffer.from('fixture@example.com:dummy').toString('base64'));
    if(url.endsWith('/auth'))return Response.json({success:true,data:null});
    if(url.endsWith('/balance'))return Response.json({success:true,data:{balance:50}});
    if(url.endsWith('/sms/testsend')){
      assert.equal(init.body.get('number'),'79990000000');
      assert.equal(init.body.get('sign'),options.sender);
      assert.match(init.body.get('text'),/^Тусовка.*000000/);
      return Response.json({success:true,data:{number:'79990000000',id:5,status:1}});
    }
    assert.equal(url,'https://gate.smsaero.ru/v2/sms/send');
    assert.equal(init.body.get('number'),phone.slice(1));
    assert.equal(init.body.get('sign'),options.sender);
    assert.match(init.body.get('text'),/^Тусовка.*012345/);
    assert.ok(init.body.get('text').length<=70);
    return Response.json({success:true,data:[{id:1,number:phone.slice(1),status:0}]});
  });
  await api.check();
  assert.deepEqual(calls.map(path=>new URL(path).pathname),['/v2/auth','/v2/sms/testsend','/v2/balance']);
  await api.send(phone,'012345');
  assert.equal(calls.length,4);
  const good={number:phone.slice(1),id:1,status:3};
  for(const data of [null,[],[good,good],{...good,number:'79000000001'},...[2,6,8,9,null].map(status=>({...good,status}))]){
    const bad=smsAero(options,async()=>Response.json({success:true,data}));
    await assert.rejects(bad.send(phone,'123456'));
  }
  const offline=smsAero(options,async()=>{throw Error('dummy');});
  await assert.rejects(offline.send(phone,'123456'),/SMS Aero не подтвердил запрос/);
});

test('Проверка SMS Aero останавливается при модерации или пустом балансе и не отправляет СМС',async()=>{
  for(const status of [8,1]){
    const calls=[];
    const api=smsAero({email:'fixture@example.com',apiKey:'dummy',sender:'SMS Aero'},async url=>{
      calls.push(new URL(url).pathname);
      return Response.json({success:true,data:{status,id:1,number:'79990000000',balance:0}});
    });
    await assert.rejects(api.check(),status===8?/модерацию/:/баланс/);
    assert.deepEqual(calls,status===8?['/v2/auth','/v2/sms/testsend']:['/v2/auth','/v2/sms/testsend','/v2/balance']);
  }
});

test('HTTP проверяет источник, не раскрывает токен в JSON, отзывает cookie',async t=>{
  const {service,inbox,db}=fixture(t);
  const origin='https://example.com';
  const server=createServer(authHandler(service,origin)).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const post=(route,body={},cookie='',from=origin)=>new Promise((resolve,reject)=>{
    const req=httpRequest({hostname:'127.0.0.1',port:server.address().port,path:'/auth-api/'+route,method:'POST',
      headers:{host:'example.com',origin:from,'content-type':'application/json',cookie,'x-real-ip':'192.0.2.1'}},async res=>{
      let text='';for await(const chunk of res)text+=chunk;
      resolve({status:res.statusCode,data:JSON.parse(text),cookie:res.headers['set-cookie']?.[0]});
    });
    req.on('error',reject);req.end(JSON.stringify(body));
  });
  assert.equal((await post('start',input,'','https://other.example.com')).status,403);
  const {data}=await post('start',input);
  assert.deepEqual(Object.keys(data).sort(),['id','retryAfter']);
  const a=await post('verify',{...demo,id:data.id,code:inbox[0].code});
  assert.equal(a.status,200);
  assert.match(a.cookie,/^__Host-.*HttpOnly; SameSite=Strict;.*Secure$/);
  assert.ok(!('token' in a.data)&&!('phone' in a.data.user));
  const cookie=a.cookie.split(';')[0];
  assert.equal((await post('session',{},cookie)).data.user.name,'Синий кит');
  assert.equal((await post('session')).data.user,null);
  assert.notEqual(db.prepare('SELECT phone FROM users').get().phone,phone);
  assert.notEqual(db.prepare('SELECT digest FROM sessions').get().digest,cookie.split('=')[1]);
  await post('logout',{},cookie);
  assert.equal((await post('session',{},cookie)).data.user,null);
});

test('Обычная сборка не включает вход, тестовый номер, перехват и серверные секреты',async()=>{
  const {boardBundle}=await import('../deploy/board.mjs');
  const origin='https://events.sample-test.workers.dev';
  for(const phone of [false,true]){
    const {files,hosting}=boardBundle(origin,phone?{phone}:undefined);
    const html=files.get('index.html').toString();
    assert.equal(html.includes('data-phone="enabled"'),phone);
    assert.doesNotMatch(html,/data-phone="check"|data-fixture=/);
    const policy=hosting.headers[0].headers.find(h=>h.key==='Content-Security-Policy').value;
    assert.equal(policy.includes("connect-src 'self' "),phone);
    const js=[...files].find(([path])=>path.endsWith('/assets/app.js'))[1].toString();
    assert.doesNotMatch(js,/Изменить номер ·/);
    assert.doesNotMatch(js,/900 000 00 00|Демо-номер|СМС не отправляются|SMS_API_ID|AUTH_PEPPER|sms\.ru\/sms\/send|phonePreview/);
  }
  assert.throws(()=>boardBundle('http://localhost:51000',{review:true,phone:true}));
});

test('Регистрация и правка поддерживают эмодзи за пределами быстрого ряда',async t=>{
  const {service:s,start,advance}=fixture(t);
  const a=s.verify({...await start(),name:'Кит',emoji:'🌙',photo:'не передавать'});
  assert.equal(a.user.emoji,'🌙');
  assert.ok(!('photo' in a.user));
  s.profile(a.token,{...a.user,emoji:'👩🏽‍🚀'});
  s.logout(a.token);
  advance(48001);
  const b=s.verify({...await start(),emoji:'😀'});
  assert.equal(b.user.emoji,'👩🏽‍🚀');
});

test('Без явного выбора эмодзи назначается один раз и остаётся после смены имени и нового входа',async t=>{
  const {service,start,advance}=fixture(t);
  const a=service.verify({...await start(),name:'Тест'});
  assert.ok(faces.includes(a.user.emoji));
  const b=service.profile(a.token,{id:a.user.id,name:'Новое имя'});
  assert.equal(b.user.emoji,a.user.emoji);
  service.logout(a.token);
  advance(48001);
  const again=service.verify({...await start(),emoji:'🛼'});
  assert.equal(again.user.emoji,a.user.emoji);
  assert.equal(again.user.name,'Новое имя');
});

test('Нужны подтверждённая сессия и имя. Разрешение одноразовое, ID встречи устойчив при повторе',async t=>{
  const {service:s,start,advance}=fixture(t);
  const draft=crypto.randomUUID();
  assert.throws(()=>s.permit(undefined,{draft}),{status:403});
  const {token}=s.verify(await start());
  assert.throws(()=>s.permit(token,{draft}),{status:403});
  const {user}=s.profile(token,demo);
  const input={draft,id:user.id};
  assert.throws(()=>s.permit(token,{draft,id:'чужой'}),{status:403});
  const issue=()=>s.permit(token,input).ticket;
  const ticket=issue(),created=s.redeem(ticket);
  assert.deepEqual(Object.keys(created).sort(),['emoji','id','name']);
  assert.equal(created.name,user.name);
  assert.equal(s.redeem(ticket),null);
  assert.deepEqual(s.redeem(issue()),created);
  assert.notEqual(s.redeem(s.permit(token,{...input,draft:crypto.randomUUID()}).ticket).id,created.id);
  const expired=issue();
  advance(60001);
  assert.equal(s.redeem(expired),null);
  const revoked=issue();
  s.logout(token);
  assert.equal(s.redeem(revoked),null);
});
