import {createWorker} from '../deploy/worker/worker.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {mkdtempSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {backup} from 'node:sqlite';
import {database,worker} from '../checks/worker.mjs';
import {adapter} from './memory-d1.mjs';
import {boardBundle} from '../deploy/board.mjs';
import {dashboard} from '../deploy/dashboard.mjs';
import {digest} from '../deploy/worker/storage.mjs';
import {reasons} from '../src/validation.mjs';
import {samples} from '../src/samples.js';
import {assertNoSharedCache} from './cache-policy.mjs';

const site='https://example.web.app',origin='https://preview.example.workers.dev';
const entry={title:'Прогулка по парку',place:'У входа',listed:true,community:'all',date:'2099-09-09',time:'15:00'};
const pixels=Buffer.alloc(196608,73).toString('base64');
async function fixture(t,file,handler=worker){
  const sql=database(file);
  const env={MODE:'closed-pilot',PUBLIC_BOARD:'enabled',SITE_ORIGIN:site,DB:adapter(sql)};
  const now=Date.now();
  for(const actor of ['a','b','c'])sql.prepare('INSERT INTO access_grants(token_hash,actor,issued_at,expires) VALUES(?,?,?,?)')
    .run(await digest(actor.repeat(64)),actor,now,now+900000);
  sql.exec("INSERT INTO moderators(actor) VALUES ('c')");
  t.after(()=>{if(sql.isOpen)sql.close();});
  async function call(path,actor,method='GET',data,version){
    const headers={Origin:site};
    if(actor)headers.Authorization='Bearer '+actor.repeat(64);
    if(data)headers['Content-Type']='application/json';
    if(version)headers['If-Match']='"'+version+'"';
    const r=await handler.fetch(new Request(origin+'/api/'+path,{method,headers,body:JSON.stringify(data)}),env);
    assertNoSharedCache(r.headers);
    assert.equal(r.headers.get('Access-Control-Allow-Origin'),site);
    return r;
  }
  return {env,sql,call};
}
test('Афиша · общедоступно только чтение открытых встреч, гостю закрывается старая ссылка',async t=>{
  const {env,call}=await fixture(t,undefined,createWorker({allowMeetingChanges:true}));
  assert.equal((await call('meetings','a','POST',{...entry,point:[129.7,62.02]})).status,400);
  const saved=await (await call('meetings','a','POST',entry)).json();
  const url='board/'+saved.id;
  assert.equal((await call(url)).status,200);
  const [item]=await (await call('board')).json();
  assert.equal(item.id,saved.id);
  assert.equal(item.mine,false);
  assert.equal(item.photo,'');
  for(const k of ['owner','actor','image','blocked','reports'])assert.equal(k in item,false);
  assert.equal((await call('board',null,'POST')).status,405);
  assert.equal((await call('meetings',null,'POST',entry)).status,401);
  assert.equal((await call('board','f')).status,401);
  assert.equal((await call('meetings/'+saved.id,'b','PUT',entry,1)).status,403);
  assert.equal((await call('meetings/'+saved.id,'a','PUT',{...entry,listed:false},1)).status,200);
  for(const actor of [null,'b','c']){
    assert.equal((await call(url,actor)).status,404);
    assert.deepEqual(await (await call('board',actor)).json(),[]);
  }
  assert.equal((await (await call(url,'a')).json()).mine,true);
  env.PUBLIC_BOARD='disabled';
  assert.equal((await call('board')).status,404);
  assert.equal((await call('review','c')).status,404);
});
test('Афиша · права модератора, скрытие версии, отказ при повторе и после отзыва роли',async t=>{
  const {call,sql}=await fixture(t);
  const item=await (await call('meetings','a','POST',entry)).json();
  const path='meetings/'+item.id;
  const {id}=await (await call(path+'/reports','b','POST',{reason:reasons[0]},1)).json();
  const decide=(actor,decision='hide')=>call('review',actor,'POST',{id,version:1,decision});
  assert.equal((await call('review')).status,401);
  for(const user of ['a','b']){
    assert.equal((await call('review',user)).status,403);
    assert.equal((await decide(user)).status,403);
  }
  const [row]=await (await call('review','c')).json();
  assert.equal(row.title,entry.title);
  assert.ok(!('sid' in row)&&!('owner' in row)&&!('point' in row));
  assert.equal((await decide('c','other')).status,400);
  assert.equal((await decide('c')).status,200);
  assert.equal((await decide('c')).status,409);
  assert.equal((await call('board/'+item.id)).status,404);
  assert.equal((await call(path,'a')).status,404);
  assert.equal(sql.prepare('SELECT reviewed_by FROM reports').get().reviewed_by,'c');
  sql.exec("DELETE FROM moderators WHERE actor='c'");
  assert.equal((await decide('c')).status,403);
});
test('Афиша · модератор не видит новое закрытое содержание в старой жалобе',async t=>{
  const {call}=await fixture(t,undefined,createWorker({allowMeetingChanges:true}));
  const item=await (await call('meetings','a','POST',entry)).json();
  const path='meetings/'+item.id;
  const {id}=await (await call(path+'/reports','b','POST',{reason:reasons[0]},1)).json();
  await call(path,'a','PUT',{...entry,listed:false,title:'Личный текст'},1);
  const [row]=await (await call('review','c')).json();
  assert.deepEqual(row,{id,version:1,state:'superseded',reason:reasons[0]});
  for(const [decision,status] of [['hide',409],['superseded',200]])
    assert.equal((await call('review','c','POST',{id,version:1,decision})).status,status);
  assert.equal((await call(path,'a')).status,200);
});
test('Афиша · после повторного открытия SQLite и восстановления копии сохраняются встречи и жалобы',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'board-check-'));
  const file=join(dir,'primary.sqlite'),copy=join(dir,'backup.sqlite');
  const {sql,call,env}=await fixture(t,file);
  env.UPLOADS='pixels';
  const saved=await (await call('meetings','a','POST',{...entry,pixels})).json();
  await call('meetings/'+saved.id+'/reports','b','POST',{reason:reasons[0]},1);
  await call('meetings','a','POST',{...entry,title:'Личная',listed:false});
  // В резервную копию для проверки не переносим действующие даже тестовые сессии.
  sql.exec("UPDATE access_grants SET revoked=1");
  await backup(sql,copy);
  sql.close();
  for(const path of [file,copy]){
    const db=database(path);
    try{
      env.DB=adapter(db);
      assert.equal((await (await call(saved.photo.slice(5))).arrayBuffer()).byteLength,196662);
      assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
      assert.equal(db.prepare('SELECT COUNT(*) n FROM meetings').get().n,2);
      assert.equal(db.prepare('SELECT COUNT(*) n FROM review_queue').get().n,1);
      assert.equal((await call('board','a')).status,401);
      assert.deepEqual((await (await call('board')).json()).map(row=>row.id),[saved.id]);
    }finally{db.close();}
  }
});
test('Панель Cloudflare · точная сборка и пустая схема без ролей и доступов',t=>{
  const output=join(mkdtempSync(join(tmpdir(),'worker-test-')),'out');
  execFileSync(process.execPath,[fileURLToPath(new URL('../deploy/dashboard.mjs',import.meta.url)),output]);
  for(const [file,content] of dashboard())
    assert.equal(readFileSync(join(output,file),'utf8'),content);
  const sql=database();
  t.after(()=>sql.close());
  for(const table of ['access_grants','moderators','meetings','reports'])
    assert.equal(sql.prepare('SELECT COUNT(*) n FROM '+table).get().n,0);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE name GLOB 'map_*'").get().n,0);
});
test('Обложка · отказ по старому URL и после закрытия, удаление, проверка обоих маршрутов',async t=>{
  const {call,env}=await fixture(t,undefined,createWorker({allowMeetingChanges:true}));
  env.UPLOADS='pixels';
  const input={...entry,pixels};
  const r=await call('meetings','a','POST',input);
  assert.equal(r.status,201);
  const {id,photo}=await r.json();
  const path='meetings/'+id;
  const pub=photo.slice(5);
  const res=await call(pub);
  assert.equal(res.headers.get('content-type'),'image/bmp');
  const data=Buffer.from(await res.arrayBuffer());
  assert.equal(data.length,196662);
  assert.equal(data.toString('ascii',0,2),'BM');
  assert.equal(data.subarray(54).toString('base64'),pixels);
  assert.equal((await call(path,'a','PUT',{...input,listed:false},1)).status,200);
  for(const who of [null,'b','c','a']){
    assert.equal((await call(pub,who)).status,404);
    for(const route of ['board/'+id,path]){
      if(!who&&route===path)continue;
      assert.equal((await call(route+'/photo?v=2',who)).status,who==='a'?200:404);
    }
  }
  assert.equal((await call(path,'a','DELETE',undefined,2)).status,204);
  assert.equal((await call(path+'/photo?v=2','a')).status,404);
});
test('Обложка · выключенный режим, недопустимый формат, ограничение размера и попыток',async t=>{
  const {call,env}=await fixture(t);
  const save=data=>call('meetings','a','POST',{...entry,...data});
  assert.equal((await save({pixels})).status,422);
  env.UPLOADS='pixels';
  assert.equal((await save({pixels:'a'.repeat(400000)})).status,413);
  assert.equal((await save({pixels:pixels.slice(1)})).status,400);
  assert.equal((await save({pixels:'!'+pixels.slice(1)})).status,400);
  assert.equal((await save({pixels})).status,429);
  assert.equal((await call('meetings','b','POST',{...entry,image:'data:image/jpeg;base64,AAAA'})).status,422);
  assert.deepEqual(await (await call('board')).json(),[]);
});

test('Старые встречи сохраняют адрес, координаты недоступны даже автору',async t=>{
  const {sql,call}=await fixture(t);
  const saved=await (await call('meetings','a','POST',entry)).json();
  sql.prepare("UPDATE meetings SET info=json_set(info,'$.point',json_array(129.7,62.02)) WHERE id=?").run(saved.id);
  const list=await call('board');
  assert.equal(list.headers.has('X-Tusovka-Map'),false);
  const [item]=await list.json();
  for(const row of [saved,item,await (await call('meetings/'+saved.id,'a')).json()]){
    assert.equal(row.place,entry.place);
    assert.ok(!('point' in row));
  }
  for(const path of ['map','tiles/14/14096/4567'])assert.equal((await call(path,'a')).status,404);
});

test('Сборка афиши содержит текстовое поле места и не загружает карты',()=>{
  const {files,hosting}=boardBundle(origin);
  const app=[...files].find(([path])=>path.endsWith('/assets/app.js'))[1].toString();
  assert.match(app,/Где встречаемся/);
  assert.match(app,/Скопировать место/);
  assert.doesNotMatch(app,/Указать на карте|map-arrow-square|geolocation|Карта встреч/);
  for(const [name,bytes] of files){
    assert.doesNotMatch(name,/\/(camera|tiles|discovery)\.m?js$/);
    if(/\.m?js$/.test(name))assert.doesNotMatch(bytes.toString(),/2gis\.|yandex\.|\/api\/(tiles|map)\b/i);
  }
  const csp=hosting.headers[0].headers.find(h=>h.key==='Content-Security-Policy').value;
  assert.ok(csp.includes('connect-src '+origin+';'));
  assert.doesNotMatch(csp,/yandex|2gis/i);
});

test('Предпросмотр фото не меняет источник до сохранения новой видимости',async()=>{
  const {coverSource}=await import('../src/thumbnail.mjs');
  for(const listed of [false,true]){
    const original={listed,id:'sample',photo:'cover',version:3};
    const draft={listed:!listed,photo:original.photo,savedCover:original};
    assert.equal(coverSource(draft),original);
    assert.equal(coverSource(original),original);
    const removed={...draft,photo:undefined};
    assert.equal(coverSource(removed),removed);
  }
});

test('Локальные примеры не попадают в сборку афиши',()=>{
  const all=files=>Buffer.concat([...files.values()]).toString();
  const preview=all(boardBundle('http://localhost:51000',{review:true}).files);
  const release=all(boardBundle(origin).files);
  for(const {title} of samples(Date.now())){
    assert.ok(preview.includes(title));
    assert.ok(!release.includes(title));
  }
  assert.throws(()=>boardBundle(origin,{review:true}),/HTTPS/);
});

test('Старая приватная встреча не становится публичной при изменении',async t=>{
  const {call,env}=await fixture(t,undefined,createWorker({allowMeetingChanges:true}));
  env.UPLOADS='pixels';
  const old={...entry,title:'Закрытая запись',listed:false};
  const saved=await (await call('meetings','a','POST',{...old,pixels})).json();
  const path='meetings/'+saved.id;
  assert.equal((await call(path,'a','PUT',{...old,title:'Правка',keepPhoto:true},1)).status,200);
  assert.equal((await call('board/'+saved.id+'/photo?v=2','a')).status,200);
  assert.equal((await call(path,'a','PUT',{...old,listed:true},2)).status,409);
  for(const actor of [null,'b','c']){
    assert.deepEqual(await (await call('board',actor)).json(),[]);
    assert.equal((await call('board/'+saved.id,actor)).status,404);
    assert.equal((await call('board/'+saved.id+'/photo?v=2',actor)).status,404);
  }
  const [owned]=await (await call('board','a')).json();
  assert.equal(owned.listed,false);
  assert.equal(owned.title,'Правка');
});
