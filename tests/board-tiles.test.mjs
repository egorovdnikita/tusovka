import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createWorker} from '../deploy/worker/worker.mjs';
import {database,worker} from '../checks/worker.mjs';
import {grid,response} from '../checks/tile-fixture.mjs';
import {adapter} from './memory-d1.mjs';
import {assertNoSharedCache} from './cache-policy.mjs';

const site='https://example.web.app',api='https://preview.example.workers.dev';
const path='/api/tiles/14/14096/4567',key='local-fixture-only';
function setup(t,handler=worker){
  const sql=database();
  t.after(()=>sql.close());
  const env={MODE:'closed-pilot',PUBLIC_BOARD:'enabled',SITE_ORIGIN:site,DB:adapter(sql),
    YANDEX_TILES:'enabled',YANDEX_TILES_ORIGIN:site,YANDEX_TILES_KEY:key};
  const call=(route=path,extra={},method='GET')=>handler.fetch(new Request(api+route,{
    method,headers:{Origin:env.SITE_ORIGIN,'CF-Connecting-IP':'192.0.2.17',...extra}
  }),env);
  return {sql,env,call};
}

test('Tiles · выпуск выключен без флага, нужного домена и секрета. Выбор включается отдельно',async t=>{
  const net=t.mock.method(globalThis,'fetch',response);
  const {env,call}=setup(t);
  const mode=async()=> (await call('/api/board')).headers.get('X-Tusovka-Map');
  for(const [name,bad] of [['SITE_ORIGIN','https://other.web.app'],['YANDEX_TILES','disabled'],
      ['YANDEX_TILES_KEY',undefined],['YANDEX_TILES_KEY','bad'],['PUBLIC_BOARD','disabled']]){
    const previous=env[name];
    env[name]=bad;
    assert.equal(await mode(),null);
    assert.equal((await call()).status,404);
    env[name]=previous;
  }
  assert.equal(await mode(),'view');
  env.YANDEX_PICKER='enabled';
  assert.equal(await mode(),'pick');
  assert.match((await call('/api/board')).headers.get('Access-Control-Expose-Headers'),/X-Tusovka-Map/);
  assert.equal(net.mock.callCount(),0);
});

test('Tiles · выпускается только PNG Якутска, поставщик не получает поля встречи и доступ автора',async t=>{
  const net=t.mock.method(globalThis,'fetch',()=>new Response(grid,{headers:{
    'Content-Type':'image/png','Set-Cookie':'ignore','X-Debug':key,'Cache-Control':'public'}}));
  const {call,sql}=setup(t);
  for(const [request,status] of [[['/api/tiles/14/0/0'],404],[['/api/tiles/014/14096/4567'],404],
    [[path+'?point=1'],400],[[path,{Origin:'https://example.com'}],403],[[path,{Cookie:'test=1'}],403],
    [[path,{Authorization:'Bearer test'}],400],[[path,{},'POST'],405],[[path,{'CF-Connecting-IP':''}],503]])
    assert.equal((await call(...request)).status,status);
  assert.equal(net.mock.callCount(),0);
  const out=await call(path,{'X-Meeting':'private',Referer:site+'/#mine'});
  assert.equal(out.status,200);
  assertNoSharedCache(out.headers);
  assert.equal(out.headers.get('Access-Control-Allow-Origin'),site);
  assert.equal(out.headers.get('Content-Type'),'image/png');
  assert.ok(!out.headers.has('X-Debug')&&!out.headers.has('Set-Cookie'));
  assert.deepEqual(Buffer.from(await out.arrayBuffer()),grid);
  const [url,opts]=net.mock.calls[0].arguments;
  const target=new URL(url);
  assert.equal(target.origin+target.pathname,'https://tiles.api-maps.yandex.ru/v1/tiles/');
  assert.deepEqual(Object.fromEntries(target.searchParams),{
    lang:'ru_RU',l:'map',projection:'web_mercator',x:'14096',y:'4567',z:'14',apikey:key});
  assert.deepEqual(opts.headers,{Accept:'image/png',Referer:site+'/'});
  assert.equal(opts.cache,'no-store');
  assert.equal(opts.redirect,'error');
  assert.equal(sql.prepare('SELECT count(*) n FROM access_grants').get().n,0);
  assert.doesNotMatch(JSON.stringify(sql.prepare('SELECT * FROM budgets').all()),/192\.0\.2\.|fixture-only/);
});

test('Tiles · битый или слишком большой ответ, редирект и исключение скрываются от браузера',async t=>{
  const net=t.mock.method(globalThis,'fetch',()=>response());
  const {call}=setup(t);
  for(const fake of [()=>new Response(key,{status:302}),()=>new Response(key,{headers:{'Content-Type':'image/png'}}),
    ()=>new Response(grid),()=>new Response(new Uint8Array(524289),{headers:{'Content-Type':'image/png'}}),
    ()=>{throw Error(key);}]){
    net.mock.mockImplementation(fake);
    const out=await call();
    assert.equal(out.status,502);
    assertNoSharedCache(out.headers);
    assert.ok(!(await out.text()).includes(key));
  }
});

test('Tiles · лимит общий для адресов, при отказе поставщика минута паузы без блокировки ленты',async t=>{
  let now=1800000000000,requests=0,status=200;
  const handler=createWorker({clock:()=>now,tileFetch:()=>{
    requests++;
    return status===200?response():new Response(key,{status});
  }});
  const {call,sql}=setup(t,handler);
  for(let i=0;i<5;i++)assert.equal((await call()).status,200);
  assert.equal((await call(path,{'CF-Connecting-IP':'192.0.2.18'})).status,429);
  assert.equal(requests,5);
  for(status of [401,403,429]){
    now+=250;
    const refused=await call();
    assert.equal(refused.status,429);
    assert.ok(!(await refused.text()).includes(key));
    const before=requests;
    now+=30000;
    const blocked=await call();
    assert.equal(blocked.status,429);
    assert.equal(blocked.headers.get('Retry-After'),'31');
    assert.equal(requests,before);
    assert.equal((await call('/api/board')).status,200);
    now+=30250;
  }
  status=200;
  assert.equal((await call()).status,200);
  sql.exec("UPDATE budgets SET used=6000 WHERE bucket='tiles:day'");
  assert.equal((await call()).status,429);
  assert.equal(requests,9);
});
