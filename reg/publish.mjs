import {awaitMaintenance} from './release-ready.mjs';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {setTimeout as delay} from 'node:timers/promises';

const env=process.env;
const origin=env.REG_ORIGIN;
const sha=env.GITHUB_SHA;
if(!/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(origin||'')||!/.+\/.+/.test(env.GITHUB_REPOSITORY||'')||
   env.GITHUB_REF!=='refs/heads/main'||env.GITHUB_EVENT_NAME!=='push'||!/^[a-f0-9]{40}$/.test(sha||''))throw Error('Неверная цель публикации');
const target=origin+'/publish.php';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const path='.data/reg/web/';
const files=Object.fromEntries(readdirSync(path).map(name=>[name,readFileSync(path+name,'utf8')]));
if(Object.keys(files).length!==5||!files['live.php']?.includes(hash(files['index.html'])))throw Error('Неполный выпуск');

if(!files['index.html'].includes(`name="build-revision" content="${sha}"`))throw Error('Другая версия интерфейса');

async function request(url,options={}){
  const response=await fetch(url,{signal:AbortSignal.timeout(35000),cache:'no-store',redirect:'error',...options});
  if(!response.ok)throw Error('Ответ HTTP '+response.status);
  return response;
}

async function current(){
  const res=await request('https://api.github.com/repos/'+env.GITHUB_REPOSITORY+'/commits/main',{
    headers:{Authorization:'Bearer '+env.GH_TOKEN, Accept:'application/vnd.github+json'}
  });
  return (await res.json()).sha===sha;
}

async function send(action,params){
  const body=gzipSync(Buffer.from(JSON.stringify({action,sha,...params})));
  const digest=hash(body);
  const url=new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL);
  url.searchParams.set('audience',target+':'+digest);
  const {value}=await (await request(url,{headers:{Authorization:'Bearer '+env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}})).json();
  if(!value||typeof value!=='string'||value.split('.').length!==3)throw Error('Не удалось получить удостоверение GitHub');
  console.log('::add-mask::'+value);
  const result=await request(target,{method:'POST',signal:AbortSignal.timeout(90000),headers:{'Content-Type':'application/octet-stream'},
    body:Buffer.concat([Buffer.from(value+'\n'),body])});
  const receipt=await result.json();
  if(receipt.sha!==sha||receipt.action!==action||receipt.digest!==digest)throw Error('Выпуск не подтверждён сервером');
  return digest;
}
async function verify(until){
  for (const [name,bytes] of Object.entries(files)){
    if(name==='live.php')continue;
    const url=origin+'/'+(name==='index.html'?'':name)+'?release='+sha;
    const response=await request(url);
    if(hash(Buffer.from(await response.arrayBuffer()))!==hash(bytes))throw Error('Не совпадает '+name);
  }
  const post=async(path,data)=>{
    const response=await request(origin+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},
      body:JSON.stringify(data)});
    if(!response.headers.get('cache-control')?.includes('no-store')||
       response.headers.get('cross-origin-resource-policy')!=='same-origin'||
       !response.headers.get('strict-transport-security')?.includes('max-age='))
      throw Error('Отсутствуют защитные заголовки API');
    return response.json();
  };
  const checkSession=()=>post('/auth-api/session',{checkBoard:true});
  // Минутное задание CLI переносит документы только для активного выпуска.
  const session=await awaitMaintenance(checkSession,sha,until,delay);
  if(session.revision!==sha)throw Error('Другая версия PHP');
  if(session.documentsReady!==true)throw Error('Редакции документов на сайте не совпадают со сборкой');
  if(env.REG_MODERATOR_SHA256&&session.moderationReady!==true)throw Error('Не подтверждена настройка модератора');
  if(!session.active||!session.mailReady||session.user!==null)throw Error('Сервер входа недоступен');
  // Проверяем ленту на сервере. Содержимое встреч не нужно передавать в GitHub.
  if(session.retentionReady!==true)throw Error('Нет подтверждения запуска очистки');
  if(session.deletionLogReady!==true)throw Error('Нет подтверждения учёта удаления');
  if(session.boardReady!==true)throw Error('Лента недоступна');
  const catalog=await post('/board.php',{op:'cityCatalog'});
  if(!catalog.streets?.length||catalog.houses?.length!==catalog.streets.length||!catalog.osm?.houses?.length)
    throw Error('Справочник адресов недоступен');
  const layers=await post('/board.php',{op:'cityMap'});
  if(!Array.isArray(layers)||layers.length!==8||layers.some(layer=>!layer?.length))
    throw Error('Карта недоступна');
}
if(!await current()){
  console.log('В main уже есть более новый коммит. Пропускаем этот выпуск.');
}else{
  const deployment=await send('deploy',{files});
  console.log('REG.RU подтвердил установку',sha);
  const until=performance.now()+120000;
  for(let attempt=0;attempt<3;attempt++){
    try{
      await verify(until);
      console.log('Содержимое сайта, вход, лента, адреса и карта проверены.');
      break;
    }catch(error){
      if(attempt<2){
        console.warn('Повторная проверка выпуска',attempt+2,error.name);
        await delay(5000);continue;
      }
      await send('rollback',{deployment});
      throw Error('Возвращены предыдущие файлы сайта. '+error.message);
    }
  }
}
