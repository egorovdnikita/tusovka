import test from 'node:test';
import {faces} from '../src/identity.js';
import {meetingSubmission} from '../src/experience.mjs';
import assert from 'node:assert/strict';
import {database,worker} from '../checks/worker.mjs';
import {adapter} from './memory-d1.mjs';
import {assertNoSharedCache} from './cache-policy.mjs';
import {digest} from '../deploy/worker/storage.mjs';
import {createWorker} from '../deploy/worker/worker.mjs';
import {openPilotSession} from '../deploy/worker/client.mjs';
import {reasons} from '../src/validation.mjs';

const day=86400000;
const future=(now,days)=>new Date(now+days*day+9*3600000).toISOString().slice(0,10);
const item={title:'Вечер настолок',place:'У входа',community:'all',
  date:future(Date.now(),30),time:'17:00',listed:false,pixels:Buffer.alloc(196608,42).toString('base64')};
function setup(t,handler=worker){
  const sql=database();
  t.after(()=>sql.close());
  const env={MODE:'closed-pilot',PUBLIC_BOARD:'enabled',VISITORS:'enabled',UPLOADS:'pixels',
    SITE_ORIGIN:'https://example.web.app',DB:adapter(sql)};
  const call=async(path,token,method='GET',body,headers={})=>{
    const r=await handler.fetch(new Request('https://preview.example.workers.dev/api/'+path,{
      method,body:JSON.stringify(body),headers:{
        Origin:env.SITE_ORIGIN,'CF-Connecting-IP':'192.0.2.10',
        ...(token?{Authorization:'Bearer '+token}:{}),
        ...(body?{'Content-Type':'application/json'}:{}),...headers
      }
    }),env);
    assertNoSharedCache(r.headers);
    assert.equal(r.headers.has('set-cookie'),false);
    return r;
  };
  const issue=(headers={},body)=>call('visitor',null,'POST',body,{'X-Tusovka-Visitor':'1',...headers});
  const open=async()=>{
    const r=await issue();
    assert.equal(r.status,201);
    const {token}=await r.json();
    assert.ok(/^[a-f0-9]{64}$/.test(token));
    return token;
  };
  return {env,sql,call,issue,open};
}
test('Посетитель · отдельное включение, только с сайта и через preflight, подмена роли отклоняется',async t=>{
  const {env,sql,call,issue}=setup(t);
  env.VISITORS='off';
  assert.equal((await issue()).status,404);
  env.VISITORS='enabled';
  assert.equal((await issue({Origin:'https://other.web.app'})).status,403);
  assert.equal((await issue({Cookie:'anything=1'})).status,403);
  assert.equal((await issue({'CF-Connecting-IP':''})).status,503);
  assert.equal((await issue({'X-Tusovka-Visitor':''})).status,403);
  assert.equal((await issue({},{actor:'c',moderator:true})).status,400);
  assert.equal((await call('visitor?actor=c',null,'POST')).status,400);
  const options=h=>call('visitor',null,'OPTIONS',undefined,{'Access-Control-Request-Method':'POST',
    'Access-Control-Request-Headers':h});
  assert.equal((await options('authorization')).status,403);
  const r=await options('x-tusovka-visitor');
  assert.equal(r.status,204);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'),env.SITE_ORIGIN);
  assert.equal(r.headers.get('Access-Control-Allow-Headers'),'x-tusovka-visitor');
  assert.equal(sql.prepare('SELECT count(*) n FROM access_grants').get().n,0);
});
test('Два посетителя с одного IP · закрытая запись, фото, запрет чужих прав и отзыв',async t=>{
  const {sql,call,open,env}=setup(t,createWorker({allowMeetingChanges:true}));
  const a=await open(),b=await open();
  assert.ok(a!==b);
  const hash=await digest(a);
  const {actor,issued_at,expires}=sql.prepare('SELECT actor,issued_at,expires FROM access_grants WHERE token_hash=?').get(hash);
  assert.ok(actor.startsWith('visitor:'));
  assert.equal(expires-issued_at,14*day);
  assert.equal(sql.prepare('SELECT count(*) n FROM access_grants WHERE token_hash IN (?,?)').get(a,b).n,0);
  // Даже ошибка оператора не должна превратить браузерную сессию в модератора.
  sql.prepare('INSERT INTO moderators(actor) VALUES(?)').run(actor);
  assert.equal((await call('review',a)).status,403);
  assert.equal((await (await call('session',a)).json()).moderator,undefined);
  const saved=await call('meetings',a,'POST',item);
  assert.equal(saved.status,201);
  const {id,photo}=await saved.json();
  const path='meetings/'+id,board='board/'+id;
  const match={'If-Match':'"1"'};
  for(const uri of [path,board,path+'/photo?v=1',photo.slice(5)]){
    assert.equal((await call(uri,a)).status,200);
    assert.equal((await call(uri,b)).status,404);
  }
  assert.deepEqual(await (await call('board',b)).json(),[]);
  assert.equal((await call('map',b)).status,404);
  assert.equal((await call(path,b,'PUT',item,match)).status,404);
  assert.equal((await call(path,b,'DELETE',undefined,match)).status,404);
  assert.equal((await call(path+'/reports',b,'POST',{reason:reasons[0]},match)).status,404);
  assert.equal((await call(path,a,'PUT',{...item,listed:true},match)).status,409);
  assert.equal((await call(board,b)).status,404);
  assert.equal((await call(photo.slice(5),b)).status,404);
  env.VISITORS='off';
  assert.equal((await call(path,a)).status,503);
  env.VISITORS='enabled';
  assert.equal((await call(path,a)).status,200);
  assert.equal((await call('session',a,'DELETE')).status,204);
  assert.equal((await call(path,a)).status,401);
  assert.equal((await call(path,await open())).status,404);
});
test('Публикация · всем доступна карточка с фото, правки доступны только автору',async t=>{
  const {call,open}=setup(t,createWorker({allowMeetingChanges:true}));
  const a=await open(),b=await open();
  const match={'If-Match':'"1"'};
  const published={...item,title:'Открытая встреча',listed:true};
  const post=await call('meetings',a,'POST',published);
  assert.equal(post.status,201);
  const shared=(await post.json()).id;
  const publicPath='meetings/'+shared;
  const other=await (await call('board/'+shared,b)).json();
  assert.equal(other.mine,false);
  assert.equal('owner' in other,false);
  assert.equal((await call(other.photo.slice(5),b)).status,200);
  assert.equal((await call(publicPath,b,'PUT',item,match)).status,403);
  assert.equal((await call(publicPath,b,'DELETE',undefined,match)).status,403);
  assert.equal((await call(publicPath,a,'PUT',{...published,listed:false},match)).status,200);
  assert.equal((await call(other.photo.slice(5),b)).status,404);
  assert.equal((await call('board/'+shared,b)).status,404);
});

test('Посетитель · ограничения выдачи и истечение через 14 дней без собственных встреч',async t=>{
  let now=Date.UTC(2026,11,27);
  const {open,call,issue,sql}=setup(t,createWorker({clock:()=>now}));
  const a=await open();
  for(let i=1;i<4;i++)await open();
  const denied=await issue();
  assert.equal(denied.status,429);
  assert.ok(Number(denied.headers.get('Retry-After'))>0);
  assert.equal(sql.prepare('SELECT count(*) n FROM access_grants').get().n,4);
  assert.equal(sql.prepare("SELECT count(*) n FROM budgets WHERE bucket LIKE '%192.0.2.10%'").get().n,0);
  now+=14*day-1;
  assert.equal((await call('session',a)).status,200);
  now++;
  assert.equal((await call('session',a)).status,401);
  assert.equal((await call('meetings',a,'POST',item)).status,401);
});

test('Лимит фото · закрытие и удаление обложки не требуют новой загрузки',async t=>{
  const now=Date.now();
  const {call,open}=setup(t,createWorker({allowMeetingChanges:true,clock:()=>now}));
  const a=await open(),b=await open();
  const {pixels,...fields}=item;
  const keep={...fields,keepPhoto:true};
  assert.equal((await call('meetings',a,'POST',keep)).status,400);
  const {id}=await (await call('meetings',a,'POST',{...item,listed:true})).json();
  const edit=(data,version,who=a)=>call('meetings/'+id,who,'PUT',data,{'If-Match':'"'+version+'"'});
  assert.equal((await edit(keep,1,b)).status,403);
  assert.equal((await edit({...keep,pixels},1)).status,400);
  const replacement=Buffer.alloc(196608,61);
  const changed=await edit({...item,listed:true,pixels:replacement.toString('base64')},1);
  assert.equal(changed.status,200);
  const {photo}=await changed.json();
  assert.equal((await call(photo.slice(5),b)).status,200);
  assert.equal((await edit(item,2)).status,429);
  assert.equal((await edit(keep,1)).status,409);
  const closed=await edit(keep,2);
  assert.equal(closed.status,200);
  const next=(await closed.json()).photo.slice(5);
  for(const uri of [next,photo.slice(5),'board/'+id])assert.equal((await call(uri,b)).status,404);
  assert.equal((await call(photo.slice(5),a)).status,404);
  assert.ok(Buffer.from(await (await call(next,a)).arrayBuffer()).subarray(54).equals(replacement));
  const removed=await edit(fields,3);
  assert.equal(removed.status,200);
  assert.equal((await removed.json()).photo,'');
  assert.equal((await call(next,a)).status,404);
  assert.equal((await edit(keep,4)).status,400);
});

test('Автор · встреча на 13-й день, возврат после перерыва, перенос, отзыв и конечный срок',async t=>{
  const start=Date.UTC(2030,0,1);
  let now=start;
  const {open,call,sql}=setup(t,createWorker({allowMeetingChanges:true,clock:()=>now}));
  const a=await open(),b=await open();
  now+=13*day;
  const create=async(token,days,title)=> {
    const res=await call('meetings',token,'POST',{...item,title,date:future(now,days)});
    assert.equal(res.status,201);
    return res.json();
  };
  const first=await create(a,30,'Шахматы');
  await create(a,1,'Настолки');
  await create(b,60,'Другая встреча');
  const path='meetings/'+first.id;
  now+=20*day;
  const session=async()=> (await call('session',a)).json();
  assert.deepEqual(await session(),{visitor:true,remainingMs:24*day+10*3600000});
  assert.equal((await (await call('board/'+first.id,a)).json()).mine,true);
  assert.equal((await call(first.photo.slice(5),a)).status,200);
  for(const who of [null,b]){
    assert.equal((await call('board/'+first.id,who)).status,404);
    assert.equal((await call(first.photo.slice(5),who)).status,404);
  }
  const {pixels,...fields}=item;
  const edit={...fields,keepPhoto:true,date:future(now,90),listed:false};
  const match={'If-Match':'"1"'};
  assert.equal((await call(path,b,'PUT',edit,match)).status,404);
  assert.equal((await call(path,a,'PUT',{...edit,date:future(now,91)},match)).status,400);
  assert.equal((await call('meetings',a,'POST',{...item,date:'9999-12-31'})).status,400);
  assert.equal((await call(path,a,'PUT',edit,match)).status,200);
  const duration=104*day+10*3600000;
  assert.equal((await session()).remainingMs,duration);
  assert.equal((await call('review',a)).status,403);
  assert.equal((await call(path,b,'DELETE',undefined,{'If-Match':'"2"'})).status,404);
  assert.equal((await call('session',b,'DELETE')).status,204);
  assert.equal((await call('session',b)).status,401);
  now+=duration-1;
  assert.equal((await session()).remainingMs,1);
  assert.equal((await call(path+'/photo?v=2',a)).status,200);
  now++;
  for(const uri of ['session',path,path+'/photo?v=2'])assert.equal((await call(uri,a)).status,401);
  assert.equal((await call(path,a,'DELETE',undefined,{'If-Match':'"2"'})).status,401);
  assert.equal(sql.prepare('SELECT count(*) n FROM meetings').get().n,3);
});

test('Браузер · таймер дольше 24 суток, старый срок не стирает доступ, отзыв завершает сессию',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.UTC(2030,0,1)});
  const {open,call}=setup(t,createWorker({clock:Date.now}));
  const token=await open();
  const clears=[];
  const connect=()=>openPilotSession({origin:'https://example.com',token,visitor:true,
    onClear:preserve=>clears.push(preserve),send:req=>call(new URL(req.url).pathname.slice(5),token,req.method)});
  const old=await connect();
  const result=await call('meetings',token,'POST',{...item,date:future(Date.now(),90)});
  assert.equal(result.status,201);
  const current=await connect();
  t.mock.timers.tick(14*day);
  assert.equal(old.signal.aborted,true);
  assert.deepEqual(clears,[true]);
  for(let i=0;i<4;i++)t.mock.timers.tick(20*day);
  assert.equal((await current.board())[0].mine,true);
  assert.equal((await call('session',token,'DELETE')).status,204);
  await assert.rejects(current.board(),{status:401});
  assert.deepEqual(clears,[true,false]);
});

test('Срок · чужая встреча, блокировка и удаление не оставляют продлённый доступ',async t=>{
  let now=Date.UTC(2030,0,1);
  const {open,call,sql}=setup(t,createWorker({allowMeetingChanges:true,clock:()=>now}));
  const a=await open(),b=await open();
  for(const days of [20,50])assert.equal((await call('meetings',a,'POST',{...item,date:future(now,days)})).status,201);
  now+=15*day;
  assert.equal((await call('session',b)).status,401);
  const [last,first]=await (await call('board',a)).json().then(rows=>rows.sort((x,y)=>y.date.localeCompare(x.date)));
  assert.equal((await call('meetings/'+last.id,a,'DELETE',undefined,{'If-Match':'"1"'})).status,204);
  assert.equal((await (await call('session',a)).json()).remainingMs,19*day+10*3600000);
  sql.prepare('UPDATE meetings SET blocked=1 WHERE id=?').run(first.id);
  assert.equal((await call('session',a)).status,401);
});

test('Браузер · уход во время проверки доступа не имитирует серверный отказ 401',async t=>{
  const events=new EventTarget();
  globalThis.addEventListener=events.addEventListener.bind(events);
  globalThis.removeEventListener=events.removeEventListener.bind(events);
  t.after(()=>{delete globalThis.addEventListener;delete globalThis.removeEventListener;});
  const clears=[];
  const args={origin:'https://example.com',visitor:true,token:'a'.repeat(64),onClear:keep=>clears.push(keep)};
  await assert.rejects(openPilotSession({...args,send:req=>{
    events.dispatchEvent(new Event('pagehide'));
    req.signal.throwIfAborted();
  }}),{name:'AbortError'});
  await assert.rejects(openPilotSession({...args,send:()=>Response.json({},{status:401})}),{status:401});
  assert.deepEqual(clears,[true,false]);
});

test('Бесплатное оформление и топ видны гостю, повторная правка не продлевает показ',async t=>{
  const {call,open,sql}=setup(t,createWorker({allowMeetingChanges:true})),owner=await open();
  const entry={...item,pixels:undefined,listed:true,appearance:{design:'sunset',hours:24}};
  const response=await call('meetings',owner,'POST',entry);
  assert.equal(response.status,201);
  const saved=await response.json(),path='meetings/'+saved.id;
  assert.equal(saved.promotedUntil-saved.promotedAt,24*3600000);
  const [guest]=await (await call('board')).json();
  assert.equal(guest.design,'sunset');
  assert.equal(guest.promotedUntil,saved.promotedUntil);
  assert.equal(guest.checkout,undefined);
  assert.equal(sql.prepare('SELECT count(*) n FROM promotion_orders').get().n,0);
  const edit=(version,appearance,listed=true)=>call(path,owner,'PUT',{...entry,listed,appearance},{'If-Match':'"'+version+'"'});
  const changed=await (await edit(1,{design:'frost',hours:24})).json();
  assert.equal(changed.promotedUntil,saved.promotedUntil);
  assert.equal(changed.design,'frost');
  assert.equal((await edit(1,entry.appearance)).status,409);
  const closed=await (await edit(2,{design:'rhythm',hours:0},false)).json();
  assert.equal(closed.design,'rhythm');
  assert.equal(closed.promotedUntil,undefined);
  assert.deepEqual(await (await call('board')).json(),[]);
});
test('Оформление отклоняет подмену цены, срока и продвижение закрытой встречи',async t=>{
  const {call,open,env}=setup(t),owner=await open();
  const create=(appearance,listed=true)=>call('meetings',owner,'POST',{...item,pixels:undefined,listed,appearance});
  const choice={design:'aurora',hours:6};
  for(const invalid of [{...choice,price:0},{...choice,promotedUntil:1},{...choice,hours:48},{...choice,design:'constructor'}])
    assert.equal((await create(invalid)).status,400);
  assert.equal((await create(choice,false)).status,400);
});
test('Бесплатное оформление отключено на стенде тестовой оплаты',async t=>{
  const {call,open,env}=setup(t),owner=await open();
  const create=appearance=>call('meetings',owner,'POST',{...item,pixels:undefined,listed:true,appearance});
  const choice={design:'aurora',hours:6};
  env.PAYMENTS='yookassa-test';
  assert.equal((await create(choice)).status,400);
  env.PAYMENTS='disabled';
  const result=await (await create(choice)).json();
  assert.equal(result.promotedUntil-result.promotedAt,6*3600000);
});

test('Лимит учитывает активные встречи, в том числе при переносе старой',async t=>{
  const {sql,open,call}=setup(t,createWorker({allowMeetingChanges:true})),token=await open();
  const seed=sql.prepare("INSERT INTO meetings(id,owner,info,listed,ends,created,duplicate) VALUES(?,?,?,1,?,1,?)");
  const old={...item,date:'2020-01-01',listed:true,pixels:undefined};
  for(let i=0;i<500;i++)seed.run(crypto.randomUUID(),'old-'+i,JSON.stringify(old),1,String(i));
  const entry={...item,listed:true,pixels:undefined};
  const response=await call('meetings',token,'POST',entry);
  assert.equal(response.status,201);
  const {id}=await response.json();
  sql.prepare('UPDATE meetings SET ends=? WHERE id<>?').run(Date.now()+86400000,id);
  sql.prepare('UPDATE meetings SET ends=1 WHERE id=?').run(id);
  const edit=()=>call('meetings/'+id,token,'PUT',entry,{'If-Match':'"1"'});
  assert.equal((await edit()).status,409);
  const create=()=>call('meetings',token,'POST',{...entry,title:'Новая встреча'});
  assert.equal((await create()).status,409);
  sql.exec("UPDATE meetings SET blocked=1 WHERE owner='old-0'");
  assert.equal((await edit()).status,200);
  assert.equal((await create()).status,409);
  sql.exec("UPDATE meetings SET ends=1 WHERE owner='old-1'");
  assert.equal((await create()).status,201);
  assert.equal(sql.prepare('SELECT count(*) n FROM meetings').get().n,502);
});

test('Афиша сообщает режим оформления и не выдаёт реквизиты',async t=>{
  const {env,call}=setup(t);
  for(const [mode,expected] of [[undefined,'free'],['disabled','free'],['invalid','off'],['yookassa-test','off']]){
    env.PAYMENTS=mode;
    const response=await call('board');
    assert.equal(response.headers.get('X-Tusovka-Promotion'),expected);
    assert.match(response.headers.get('Access-Control-Expose-Headers'),/X-Tusovka-Promotion/);
  }
  Object.assign(env,{YOOKASSA_SHOP_ID:'123',YOOKASSA_SECRET_KEY:'test_example'});
  assert.equal((await call('board')).headers.get('X-Tusovka-Promotion'),'test');
});

test('Бесплатный выпуск работает без таблицы заказов и не подключает шлюз',async t=>{
  const {bundleWorker}=await import('../deploy/dashboard.mjs');
  const code=await bundleWorker({freeOnly:true});
  assert.doesNotMatch(code,/YOOKASSA|api\.yookassa|promotion_orders|https:\/\/yookassa/i);
  const {default:handler}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
  const {env,sql,call,open}=setup(t,handler);
  sql.exec('DROP TABLE IF EXISTS promotion_orders');
  Object.assign(env,{PAYMENTS:'yookassa-test',YOOKASSA_SHOP_ID:'123',YOOKASSA_SECRET_KEY:'test_example'});
  const token=await open();
  const saved=await call('meetings',token,'POST',{...item,listed:true,appearance:{design:'sunset',hours:6}});
  assert.equal(saved.status,201);
  const meeting=await saved.json();
  assert.equal(meeting.design,'sunset');
  assert.equal(meeting.promotedHours,6);
  assert.equal(meeting.checkout,undefined);
  assert.equal((await call('board')).headers.get('X-Tusovka-Promotion'),'free');
  assert.equal((await call('meetings/'+meeting.id+'/promotion',token,'POST',{})).status,404);
});

test('Новая встреча не публикует скрытые поля из черновика',()=>{
  const extra={description:'Старый текст',group:'https://t.me/example',host:'Участник',design:'frost',listed:false};
  const fields={title:item.title,place:item.place,date:item.date,time:item.time,image:'',coverId:undefined};
  for(const draft of [fields,{...fields,...extra}]){
    const saved=meetingSubmission(draft);
    assert.equal(saved.listed,true);
    assert.equal(saved.title,item.title);
    for(const key of ['description','host','group','appearance','design'])assert.ok(!Object.hasOwn(saved,key));
  }
});

test('Без вложения у публикации, строки ленты и открытой встречи нет фотографии',async t=>{
  const {open,call}=setup(t),owner=await open();
  const {title,place,date,time,community}=item;
  const {image,...fields}=meetingSubmission({title,place,date,time,image:''});
  assert.equal(image,'');
  assert.equal(fields.coverId,undefined);
  const response=await call('meetings',owner,'POST',{...fields,community});
  assert.equal(response.status,201);
  const saved=await response.json();
  const [row]=await (await call('board')).json();
  const detail=await (await call('board/'+saved.id)).json();
  for(const record of [saved,row,detail]){
    assert.equal(record.id,saved.id);
    assert.equal(record.photo,'');
    assert.ok(!record.image&&!record.coverId);
  }
  assert.equal((await call('board/'+saved.id+'/photo?v='+saved.version)).status,404);
});

test('Публикация доступна, правка и удаление запрещены даже владельцу. Фото и приватность сохраняются',async t=>{
  const {open,call,sql}=setup(t),owner=await open(),guest=await open();
  for(const listed of [false,true]){
    const source={...item,listed,place:listed?'Холл':'Крыльцо',group:'https://t.me/example',description:'Сохранить',host:'Участник'};
    const response=await call('meetings',owner,'POST',source);
    assert.equal(response.status,201);
    const saved=await response.json(),path='meetings/'+saved.id;
    const read=()=>sql.prepare('SELECT * FROM meetings WHERE id=?').get(saved.id);
    const before=read();
    assert.ok(before && saved.photo);
    const headers={'If-Match':'"'+saved.version+'"'};
    for(const method of ['PUT','DELETE']){
      const preflight=await call(path,null,'OPTIONS',undefined,{
        'Access-Control-Request-Method':method,'Access-Control-Request-Headers':'authorization, if-match'});
      assert.equal(preflight.status,403);
      const body=method==='PUT'?{...source,title:'Другая встреча',listed:!listed}:undefined;
      for(const actor of [owner,guest])assert.equal((await call(path,actor,method,body,headers)).status,405);
    }
    assert.deepEqual(read(),before);
    assert.deepEqual(await (await call(path,owner)).json(),saved);
    assert.equal((await call('board/'+saved.id)).status,listed?200:404);
    assert.equal((await call('board/'+saved.id+'/photo?v='+saved.version)).status,listed?200:404);
    if(listed)assert.equal((await call(path+'/interest',guest,'POST',{liked:true})).status,200);
  }
});

test('Аватар доступен читателю отдельно от обложки и только для актуальной общей встречи',async t=>{
  const {open,call}=setup(t,createWorker({allowMeetingChanges:true})),owner=await open(),reader=await open();
  const person={name:'Пример',emoji:'🦊'};
  const author={...person,pixels:Buffer.alloc(96*96*3,77).toString('base64')};
  const data={...item,listed:true,pixels:undefined};
  const result=await call('meetings',owner,'POST',{...data,author});
  assert.equal(result.status,201);
  const saved=await result.json(),path='board/'+saved.id,avatar=path+'/avatar?v=';
  for(const user of [reader,null]){
    const [row]=await (await call('board',user)).json();
    for(const record of [row,await (await call(path,user)).json()]){
      assert.equal(record.mine,false);
      assert.equal(record.photo,'');
      assert.deepEqual(record.author,person);
      assert.equal(record.hasAvatar,true);
      assert.ok(!('avatarPixels' in record));
    }
    const image=await call(avatar+'1',user);
    assert.equal(image.headers.get('content-type'),'image/bmp');
    assert.equal((await image.arrayBuffer()).byteLength,54+96*96*3);
    assert.equal((await call(path+'/photo?v=1',user)).status,404);
  }
  const edit=(who,version,fields)=>call('meetings/'+saved.id,who,'PUT',fields,{'If-Match':'"'+version+'"'});
  assert.equal((await edit(reader,1,data)).status,403);
  assert.equal((await edit(owner,1,{...data,author:person})).status,400);
  const edited=await edit(owner,1,{...data,pixels:item.pixels});
  assert.equal(edited.status,200);
  assert.deepEqual((await edited.json()).author,person);
  assert.equal((await call(avatar+'1')).status,404);
  assert.equal((await call(avatar+'2')).status,200);
  assert.equal((await call(path+'/photo?v=2')).status,200);
  assert.equal((await edit(owner,2,{...data,listed:false})).status,200);
  assert.equal((await call(avatar+'2')).status,404);
  assert.equal((await call(avatar+'3')).status,404);
});
test('Эмодзи автора не требует файла. Нельзя передать ссылку, чужой ID или отметку верификации',async t=>{
  const {open,call}=setup(t),owner=await open();
  const author={name:'Тест',emoji:'🐙'},data={...item,listed:true,pixels:undefined};
  for(const extra of [{id:'user'},{badge:true},{pixels:'https://example.com/avatar'},{emoji:'текст'}]){
    assert.equal((await call('meetings',owner,'POST',{...data,author:{...author,...extra}})).status,400);
  }
  const response=await call('meetings',owner,'POST',{...data,author});
  assert.equal(response.status,201);
  const [row]=await (await call('board')).json();
  assert.deepEqual(row.author,author);
  assert.ok(!row.hasAvatar);
  assert.equal((await call('board/'+row.id+'/avatar?v=1')).status,404);
});

test('Без профиля у встреч одного автора одинаковый эмодзи для всех читателей, ID владельца скрыт',async t=>{
  const {open,call,sql}=setup(t),owner=await open(),reader=await open();
  const data={...item,listed:true,pixels:undefined};
  const records=[];
  for(const title of ['Тест А','Тест Б']){
    const response=await call('meetings',owner,'POST',{...data,title});
    assert.equal(response.status,201);
    records.push(await response.json());
  }
  const emoji=records[0].emoji;
  assert.ok(faces.includes(emoji));
  for(const user of [null,owner,reader]){
    const feed=await (await call('board',user)).json();
    assert.equal(feed.length,2);
    for(const row of feed){
      assert.equal(row.emoji,emoji);
      assert.ok(!('owner' in row));
      assert.equal((await (await call('board/'+row.id,user)).json()).emoji,emoji);
    }
  }
  for(const row of sql.prepare('SELECT info FROM meetings').all())assert.ok(!('emoji' in JSON.parse(row.info)));
});

test('Публикация с профилем · гость не создаёт встречу, повтор после потери ответа не дублирует её',async t=>{
  const {sql,call,open,env}=setup(t);
  env.REQUIRE_PROFILE='enabled';
  const token=await open();
  const fields={...item,listed:true,author:{name:'Подмена',emoji:'😺'}};
  const send=data=>call('meetings',token,'POST',data);
  const id=crypto.randomUUID();
  const access=new Set(['first','retry']);
  const count=()=>sql.prepare('SELECT count(*) n FROM meetings').get().n;
  assert.equal((await send({...fields,pixels:undefined})).status,503);
  env.PROFILES={redeem:ticket=>access.delete(ticket)?{id,name:'Синий кит',emoji:'🐙'}:null};
  assert.equal((await send({...fields,pixels:undefined})).status,403);
  assert.equal(count(),0);
  const first=await send({...fields,ticket:'first'});
  assert.equal(first.status,201);
  const created=await first.json();
  assert.equal(created.id,id);
  assert.deepEqual(created.author,{name:'Синий кит',emoji:'🐙'});
  assert.ok(created.photo&&created.mine);
  assert.ok(!('ticket' in created));
  assert.equal((await send({...fields,ticket:'first',pixels:undefined})).status,403);
  const retry=await send({...fields,ticket:'retry'});
  assert.equal(retry.status,201);
  assert.deepEqual(await retry.json(),created);
  assert.equal(count(),1);
  assert.equal(sql.prepare('SELECT version FROM meetings').get().version,1);
  const stranger=await open();
  access.add('other');
  assert.equal((await call('meetings',stranger,'POST',{...fields,ticket:'other'})).status,409);
  assert.equal(count(),1);
});

test('Лента · перенос меняет срок показа, после 30 минут в профиле остаются фото и отклики',async t=>{
  const start=Date.parse('2030-12-31T23:50:00+09:00');
  let now=start-day;
  const {open,call,sql}=setup(t,createWorker({allowMeetingChanges:true,clock:()=>now}));
  const author=await open(),reader=await open();
  const draft={...item,date:'2030-12-31',time:'22:30',listed:true};
  const created=await (await call('meetings',author,'POST',draft)).json();
  const {pixels,...fields}=draft;
  const path='meetings/'+created.id;
  const shifted=await call(path,author,'PUT',{...fields,time:'23:50',keepPhoto:true},{'If-Match':'"1"'});
  assert.equal(shifted.status,200);
  assert.equal((await call(path+'/interest',reader,'POST',{liked:true})).status,200);
  const board=async who=>(await call('board',who)).json();
  const page=async()=>(await (await call('meetings',reader)).json()).items;
  const before=sql.prepare('SELECT * FROM meetings').get();
  now+=31*60000;
  assert.equal((await board(null)).length,1);
  now=start+30*60000-1;
  assert.equal((await board(null))[0].id,created.id);
  assert.equal((await page())[0].id,created.id);
  now++;
  assert.deepEqual(await board(null),[]);
  assert.deepEqual(await board(reader),[]);
  assert.deepEqual(await page(),[]);
  const [saved]=await board(author);
  assert.ok(saved.mine&&saved.listed&&saved.photo);
  assert.equal(saved.interest,1);
  assert.equal(saved.version,2);
  assert.equal((await call(saved.photo.slice(5),author)).status,200);
  assert.deepEqual(sql.prepare('SELECT * FROM meetings').get(),before);
});
