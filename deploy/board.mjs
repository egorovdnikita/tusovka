// Собираем только интерфейс и правила Hosting. Никаких вызовов CLI или облака.
import {existsSync,readFileSync,writeFileSync,mkdirSync,readdirSync,lstatSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {sha,versionPath,workerAddress} from './configure.mjs';
import {bundle,hosting} from './prepare.mjs';

export const logoDigest='21a9f078a714107eb7a689ecfd985b68163a0c1a6b5585ae887541c23580dd87';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
export function boardBundle(origin,{review=false}={}){
  if(!workerAddress(origin) &&
     !(review&&/^http:\/\/localhost:\d+$/.test(origin)))throw Error('Укажите только HTTPS origin отдельного Worker.');
  const demo=bundle();
  const assets=new Map();
  for(const [name,content] of demo)if(name.startsWith('v/'))assets.set(name.replace(/^v\/[0-9a-f]{20}\//,''),content);
  // Тестовый мост не входит в артефакт настоящего сайта.
  const connection=review?read('../checks/board-connection.mjs').replace('http://localhost:0',origin):
    `export const origin=${JSON.stringify(origin)};
    export const invitation=value=>value;
    export const send=request=>fetch(request);`;
  assets.set('src/connection.mjs',Buffer.from(connection));
  // В репозитории нет изображений поставщика. Без официального знака доступна схема.
  const file=new URL('../server/yandex-logo.png',import.meta.url);
  let logo='';
  if(review){
    logo='data:image/svg+xml;base64,'+Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="88" height="48"><text x="16" y="29">Тест</text></svg>').toString('base64');
  }else if(existsSync(file)){
    if(!lstatSync(file).isFile())throw Error('Нужен обычный PNG логотипа.');
    const png=readFileSync(file);
    if(sha(png)!==logoDigest)
      throw Error('Проверьте официальный логотип карты.');
    logo='data:image/png;base64,'+png.toString('base64');
  }
  assets.set('src/api.mjs',Buffer.from(read('board-api.mjs').replace('__YANDEX_LOGO__',logo)));
  assets.set('src/client.mjs',Buffer.from(read('worker/client.mjs')));
  assets.set('src/thumbnail.mjs',Buffer.from(read('../src/thumbnail.mjs')));
  assets.set('src/refresh.mjs',Buffer.from(read('../src/refresh.mjs')));
  const version=versionPath(assets);
  const html=demo.get('index.html').toString().replaceAll(/v\/[a-f0-9]{20}\//g,version)
    .replace('data-deployment="static"','data-deployment="'+(review?'review':'board')+'"');
  const config=structuredClone(hosting);
  config.public='public';
  const csp=config.headers[0].headers.find(h=>h.key==='Content-Security-Policy');
  csp.value=csp.value.replace("connect-src 'none'",'connect-src '+origin).replace(' https://static.maps.2gis.com','');
  if(!csp.value.includes('connect-src '+origin+';'))throw Error('Не удалось ограничить адрес API.');
  return {files:new Map([['index.html',Buffer.from(html)],...[...assets].map(([name,bytes])=>[version+name,bytes])]),hosting:config};
}
export function buildBoard(origin,dir,check=false){
  const {files,hosting}=boardBundle(origin);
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
