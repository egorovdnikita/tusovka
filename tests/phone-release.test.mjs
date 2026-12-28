import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request as httpRequest} from 'node:http';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {phoneRelease} from '../deploy/phone-release.mjs';
import {database} from '../checks/worker.mjs';
import {adapter} from './memory-d1.mjs';

const site='https://meet.example.com',api='https://events.example.workers.dev';
const phone='+79000000000',bridge='test-only-'.repeat(5);

test('Собранный выпуск · профиль по коду, обмен разрешения через HTTP и одна публикация после повторной попытки',async t=>{
  const tmp=mkdtempSync(join(tmpdir(),'phone-release-')),dir=join(tmp,'app');
  t.after(()=>rmSync(tmp,{recursive:true,force:true}));
  await assert.rejects(phoneRelease('http://meet.example.com',api,dir));
  await phoneRelease(site,api,dir);
  const read=path=>readFileSync(join(dir,path),'utf8');
  const html=read('site/public/index.html'),proxy=read('Caddyfile');
  assert.match(html,/data-phone="enabled"/);
  assert.doesNotMatch(html,/data-fixture|data-deployment="review"/);
  assert.match(proxy,/connect-src 'self' https:\/\/events\.example\.workers\.dev;/);
  assert.match(proxy,/header_up X-Real-IP \{remote_host\}/);
  const web=join(dir,'site/public');
  for(const path of readdirSync(web,{recursive:true,withFileTypes:true})){
    if(!path.isFile()||!/[.](m?js|css|html)$/.test(path.name))continue;
    const text=readFileSync(join(path.parentPath,path.name),'utf8');
    assert.doesNotMatch(text,/PROFILE_BRIDGE_TOKEN|AUTH_PEPPER|SMS_AERO_KEY|gate\.smsaero|internal\/redeem|900 000 00 00|phonePreview/);
  }
  const load=file=>import(pathToFileURL(join(dir,'service/auth',file+'.mjs')));
  const {authHandler,config}=await load('server'),{accounts}=await load('accounts');
  const {smsAero}=await load('sms');
  assert.throws(()=>config({}));
  const settings={AUTH_DB:join(tmp,'auth.sqlite'),AUTH_ORIGIN:site,AUTH_PEPPER:'fixture-only-'.repeat(3),
    PROFILE_BRIDGE_TOKEN:bridge,SMS_DAILY_LIMIT:'4',SMS_AERO_EMAIL:'test@example.com',SMS_AERO_KEY:'dummy',SMS_SENDER:'SMS Aero'};
  assert.throws(()=>config({...settings,PROFILE_BRIDGE_TOKEN:settings.AUTH_PEPPER}));
  const {file,pepper,dailyLimit}=config(settings);
  const db=new DatabaseSync(file),sql=database();
  t.after(()=>{db.close();sql.close();});
  let code,time=Date.now();
  const {send}=smsAero({email:'test@example.com',apiKey:'dummy',sender:'SMS Aero'},async(url,{body})=>{
    assert.equal(url,'https://gate.smsaero.ru/v2/sms/send');
    code=body.get('text').match(/\d{6}/)[0];
    return Response.json({success:true,data:{number:phone.slice(1),status:3,id:1}});
  });
  const service=accounts({db,pepper,dailyLimit,send,now:()=>time});
  const server=createServer(authHandler(service,site,bridge)).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  function post(path,body,headers={}){
    return new Promise((resolve,reject)=>{
      const req=httpRequest({hostname:'127.0.0.1',port:server.address().port,path,method:'POST',
        headers:{Host:new URL(site).host,'Content-Type':'application/json','X-Real-IP':'192.0.2.1',...headers}},res=>{
        const chunks=[];
        res.on('data',chunk=>chunks.push(chunk));
        res.on('end',()=>resolve(new Response(Buffer.concat(chunks),{status:res.statusCode,headers:res.headers})));
      });
      req.on('error',reject);req.end(JSON.stringify(body));
    });
  }
  let cookie='';
  async function auth(route,data={},status=200){
    const response=await post('/auth-api/'+route,data,{Origin:site,Cookie:cookie});
    assert.equal(response.status,status);
    const issued=response.headers.get('set-cookie');
    if(issued)cookie=issued.split(';')[0];
    return response.json();
  }
  // Запросы собранного Worker идут через настоящий HTTP-обработчик на loopback.
  const http=t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(url,site+'/internal/redeem');
    assert.equal(init.redirect,'error');
    assert.deepEqual(Object.keys(JSON.parse(init.body)),['ticket']);
    return post('/internal/redeem',JSON.parse(init.body),init.headers);
  });
  const {default:worker}=await import('data:text/javascript;base64,'+Buffer.from(read('worker.js')).toString('base64'));
  const env={MODE:'closed-pilot',SITE_ORIGIN:site,DB:adapter(sql),PUBLIC_BOARD:'enabled',VISITORS:'enabled',UPLOADS:'pixels'};
  const headers={Origin:site,'CF-Connecting-IP':'192.0.2.1'};
  const visitor=await worker.fetch(new Request(api+'/api/visitor',{method:'POST',headers:{...headers,'X-Tusovka-Visitor':'1'}}),env);
  assert.equal(visitor.status,201);
  const {token}=await visitor.json();
  const item={community:'all',title:'Настолки',date:new Date(Date.now()+3*86400000).toISOString().slice(0,10),
    time:'13:30',place:'У входа',listed:true,author:{name:'Подмена',emoji:'😀'},pixels:Buffer.alloc(196608,40).toString('base64')};
  const publish=(ticket,photo=false)=>worker.fetch(new Request(api+'/api/meetings',{method:'POST',
    headers:{...headers,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({...item,ticket,pixels:photo?item.pixels:undefined})}),env);
  const count=()=>sql.prepare('SELECT count(*) n FROM meetings').get().n;
  assert.equal((await publish()).status,403);
  const input={phone,consent:true};
  const {id}=await auth('start',input);
  await auth('verify',{id,code:code==='000000'?'111111':'000000'},400);
  await auth('publication',{},403);
  const {user}=await auth('verify',{id,code,name:'Алекс',emoji:'🐙'});
  assert.equal(count(),0);
  const draft=crypto.randomUUID(),permit=async()=>(await auth('publication',{draft,id:user.id})).ticket;
  const ticket=await permit();
  assert.equal((await post('/internal/redeem',{ticket},{Origin:site})).status,403);
  assert.equal((await publish(ticket)).status,503);
  assert.equal(http.mock.callCount(),0);
  env.PROFILE_BRIDGE_TOKEN=bridge;
  const first=await publish(ticket,true);
  assert.equal(first.status,201);
  const saved=await first.json();
  assert.deepEqual(saved.author,{name:'Алекс',emoji:'🐙'});
  assert.ok(saved.photo);
  assert.equal((await publish(ticket)).status,403);
  const replay=await publish(await permit(),true);
  assert.equal(replay.status,201);
  assert.deepEqual(await replay.json(),saved);
  assert.equal(count(),1);
  const feed=await (await worker.fetch(new Request(api+'/api/board',{headers}),env)).json();
  assert.equal(feed[0].id,saved.id);
  for(const privateValue of [phone,bridge,ticket,user.id])assert.ok(!JSON.stringify(feed).includes(privateValue));
  const revoked=await permit();
  await auth('logout');
  assert.equal((await post('/internal/redeem',{ticket:revoked},{Authorization:'Bearer '+bridge})).status,403);
  time+=49000;
  const again=await auth('start',input);
  assert.deepEqual((await auth('verify',{id:again.id,code})).user,user);
  assert.equal(count(),1);
});
