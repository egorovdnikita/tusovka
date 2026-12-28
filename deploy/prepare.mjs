// Локальная сборка Firebase Hosting. Нет сетевых запросов или привязки к проекту.
import {mkdirSync,readFileSync,writeFileSync,existsSync,readdirSync,lstatSync,renameSync,rmSync,mkdtempSync} from 'node:fs';
import {compileApp} from '../build.mjs';
import {createHash} from 'node:crypto';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
export const destination=join(root,'dist');
export const hosting=JSON.parse(readFileSync(join(root,'firebase.json'),'utf8')).hosting;
const sources=[
  'credits.html','src/artwork.mjs','style.css','vendor/ui.js','assets/app.css','assets/app.js',
  ...['api','communities','experience','meetings','promotion','qrcode','story','validation'].map(n=>'src/'+n+'.mjs'),
  ...['inter','inter-tight'].flatMap(face=>['latin','cyrillic'].map(lang=>'assets/'+face+'-'+lang+'-wght-normal.woff2')),
  ...['Box-UI','Inter','Inter-regular','QR','React'].map(name=>'assets/'+name+'-LICENSE.txt')
];

function read(path){
  const file=join(root,path);
  if(!lstatSync(file).isFile())throw Error('Неверный тип файла '+path);
  return readFileSync(file);
}
function fingerprint(entries){
  const hash=createHash('sha256');
  for(const [path,data] of entries)hash.update(path+'\0'+data.length+'\0').update(data);
  return hash.digest('hex').slice(0,20);
}
export function bundle({review=false,showSamples=false}={}){
  const compiled=compileApp({review,showSamples});
  const resources=sources.map(path=>[path,compiled.get(path)??read(path==='credits.html'?'deploy/credits.html':path)]);
  const prefix='v/'+fingerprint(resources)+'/';
  const html=read('index.html').toString()
    .replace('<html lang="ru"','<html lang="ru" data-deployment="static"')
    .replace('Для запуска откройте сайт через локальный сервер из README.md.','Загружаем афишу…')
    .replace(/"(style\.css|assets\/app\.(?:css|js))"/g,(_,file)=>'"'+prefix+file+'"');
  if(!html.includes('data-deployment="static"')||html.split(prefix).length!==4)
    throw Error('Изменён формат index.html. Проверьте ссылки на ресурсы.');
  return new Map([['index.html',Buffer.from(html)],...resources.map(([name,data])=>[prefix+name,data])]);
}

// Проверяем весь каталог, который получил бы Hosting, включая лишние файлы.
export function verify(out=destination){
  const expected=bundle();
  checkOutput(out);
  for(const [name,bytes] of expected){
    const file=join(out,name);
    if(!existsSync(file)||!readFileSync(file).equals(bytes))
      throw Error('Сборка не совпадает с исходниками. Проверьте '+name);
  }
  return expected;
}

// Не удаляем неизвестные или изменённые файлы в каталоге назначения.
function checkOutput(out){
  if(!existsSync(out))return;
  if(!lstatSync(out).isDirectory())throw Error('Ожидается отдельный каталог сборки.');
  const entries=readdirSync(out,{recursive:true});
  if(!entries.length)return;
  const unknown=()=>{throw Error('В каталоге сборки найден посторонний файл или ручная правка.');};
  const version=entries.find(name=>/^v\/[a-f0-9]{20}$/.test(name));
  if(!version)unknown();
  const allowed=['index.html',...sources.map(name=>version+'/'+name)];
  for(const name of entries){
    const stat=lstatSync(join(out,name));
    if(stat.isDirectory()&&allowed.some(path=>path.startsWith(name+'/')))continue;
    if(!allowed.includes(name)||!stat.isFile()||stat.nlink>1)unknown();
  }
  const resources=sources.filter(name=>entries.includes(version+'/'+name))
    .map(name=>[name,readFileSync(join(out,version,name))]);
  if('v/'+fingerprint(resources)!==version)unknown();
  const index=readFileSync(join(out,'index.html'),'utf8');
  if(!index.includes('data-deployment="static"')||!index.includes(version))unknown();
}

export function prepare(out=destination){
  if(hosting.public!=='dist'||hosting.rewrites||hosting.redirects||hosting.site||hosting.target)
    throw Error('Разрешена только изолированная статическая сборка.');
  checkOutput(out);
  const data=bundle();
  const staging=mkdtempSync(join(dirname(out),'.tusovka-build-'));
  const previous=staging+'-old';
  try{
    for(const [file,bytes] of data){
      mkdirSync(dirname(join(staging,file)),{recursive:true});
      writeFileSync(join(staging,file),bytes);
    }
    if(existsSync(out))renameSync(out,previous);
    try {renameSync(staging,out);}
    catch(error){if(existsSync(previous))renameSync(previous,out);throw error;}
    if(existsSync(previous))rmSync(previous,{recursive:true});
  }finally{if(existsSync(staging))rmSync(staging,{recursive:true});}
  return data;
}
if(import.meta.main){
  if(!process.argv.includes('--check'))prepare();
  const data=verify();
  console.log('Firebase Hosting · локальная статика в dist · '+data.size+' файлов · '+
    [...data.values()].reduce((n,b)=>n+b.length,0)+' байт');
}
