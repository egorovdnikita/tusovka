// Собираем только интерфейс и правила Hosting. Никаких вызовов CLI или облака.
import {readFileSync,writeFileSync,mkdirSync,readdirSync,lstatSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {versionPath,workerAddress} from './configure.mjs';
import {bundle,hosting} from './prepare.mjs';

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
export function boardBundle(origin,{review=false,phone=false,showSamples=false}={}){
  if(showSamples&&phone)throw Error('Публичные примеры отключаются при запуске регистрации.');
  if(typeof phone!=='boolean'||phone&&review)throw Error('Стенд и подключённый вход несовместимы.');
  if(review?!/^http:\/\/localhost:\d+$/.test(origin):!workerAddress(origin))
    throw Error('Укажите только HTTPS origin отдельного Worker.');
  const demo=bundle({review,showSamples});
  const assets=new Map();
  for(const [name,content] of demo)if(name.startsWith('v/'))assets.set(name.replace(/^v\/[0-9a-f]{20}\//,''),content);
  // Тестовый мост не входит в артефакт настоящего сайта.
  const connection=review?read('../checks/board-connection.mjs').replace('http://localhost:0',origin):
    `export const origin=${JSON.stringify(origin)};
    export const invitation=value=>value;
    export const send=request=>fetch(request);`;
  assets.set('src/connection.mjs',Buffer.from(connection));
  assets.set('src/api.mjs',Buffer.from(read('board-api.mjs')));
  assets.set('src/client.mjs',Buffer.from(read('worker/client.mjs')));
  assets.set('src/thumbnail.mjs',Buffer.from(read('../src/thumbnail.mjs')));
  assets.set('src/refresh.mjs',Buffer.from(read('../src/refresh.mjs')));
  const version=versionPath(assets);
  const html=demo.get('index.html').toString().replaceAll(/v\/[a-f0-9]{20}\//g,version)
    .replace('data-deployment="static"','data-deployment="'+(review?'review':'board')+'"'+(phone?' data-phone="enabled"':''));
  const config=structuredClone(hosting);
  config.public='public';
  const csp=config.headers[0].headers.find(h=>h.key==='Content-Security-Policy');
  csp.value=csp.value.replace("connect-src 'none'",'connect-src '+origin);
  if(!csp.value.includes('connect-src '+origin+';'))throw Error('Не удалось ограничить адрес API.');
  if(phone)csp.value=csp.value.replace('connect-src ',"connect-src 'self' ");
  return {files:new Map([['index.html',Buffer.from(html)],...[...assets].map(([name,bytes])=>[version+name,bytes])]),hosting:config};
}
export function buildBoard(origin,dir,check=false,{phone=false}={}){
  const {files,hosting}=boardBundle(origin,{phone});
  const paths=new Map([['firebase.json',Buffer.from(JSON.stringify({hosting},null,2)+'\n')]]);
  for(const [file,data] of files)paths.set('public/'+file,data);
  if(!check){
    mkdirSync(dir); // Только новый каталог. Не трогаем старую сборку.
    for(const [file,data] of paths){
      mkdirSync(dirname(join(dir,file)),{recursive:true});
      writeFileSync(join(dir,file),data,{flag:'wx'});
    }
  }
  if(!lstatSync(dir).isDirectory())throw Error('Неверный каталог.');
  for(const file of readdirSync(dir,{recursive:true})){
    const stat=lstatSync(join(dir,file));
    if(stat.isDirectory()&&[...paths.keys()].some(path=>path.startsWith(file+'/')))continue;
    if(!stat.isFile()||stat.nlink!==1||!paths.has(file))throw Error('В сборке есть посторонний файл.');
  }
  for(const [file,data] of paths)if(!readFileSync(join(dir,file)).equals(data))throw Error('Сборка изменилась.');
  return files.size;
}
if(import.meta.main){
  const [origin,dir,option]=process.argv.slice(2);
  if(!dir||option&&option!=='--check')throw Error('Нужны адрес API и отдельный каталог для сборки.');
  console.log('Афиша · проверено файлов сайта',buildBoard(origin,dir,option==='--check'));
}
