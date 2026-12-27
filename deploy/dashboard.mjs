// Сборка одного модуля для редактора Cloudflare без npm, Wrangler и сетевых вызовов.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {communities} from '../src/communities.mjs';

const read=file=>readFileSync(new URL(file,import.meta.url),'utf8');
function part(file,start,end){
  const source=read(file);
  const a=source.indexOf(start),b=source.indexOf(end,a);
  if(a<0||b<=a)throw Error('Проверьте границы модуля '+file);
  return source.slice(a,b);
}
export function dashboard(){
  const meetings='../src/meetings.mjs';
  const code=[
    '// Тусовки. Сборка для Cloudflare Worker. Нужна привязка DB. По умолчанию выключен.',
    'const communities='+JSON.stringify(communities.map(({id})=>({id})))+';',
    'const examples=[];',
    part(meetings,'const topics =','function yakutskNow'),
    part(meetings,'export function validPoint','export function mapLink'),
    part(meetings,'function groupLink','export function groupTarget'),
    part('../src/promotion.mjs','export const startsAt','\n'),
    part('../src/thumbnail.mjs','export const side','export function photoData'),
    part('../src/tiles.mjs','export const tilesConfig','// Параметры URL'),
    part('../src/tiles.mjs','export function tileRequest','// Зум камеры'),
    read('../server/tile-data.mjs'),
    read('../src/validation.mjs'),
    // В этой сборке JSON с чужим JPEG никогда не принимаем, даже при ошибке конфигурации.
    "function jpeg(){throw new Invalid('Передайте пиксели обложки.');}",
    ...['storage','quota','review','moderation','tiles','worker'].map(name=>read('worker/'+name+'.mjs'))
  ].join('\n').replace(/^import \{[^\n]+\} from '[^']+';$/gm,'').replace(/^export (?!default )/gm,'');
  if(/^import |node:|require\(|process\.env|localStorage|document\./m.test(code)||
     code.split('export default createWorker();').length!==2)throw Error('Проверьте зависимости Worker.');
  const sql=['0001_initial','0002_review'].map(name=>read('worker/migrations/'+name+'.sql')).join('\n');
  const statements=[];
  let current='';
  for(const line of sql.split('\n')){
    if(!line.trim()||line.trimStart().startsWith('--'))continue;
    current+=line+'\n';
    if(current.startsWith('CREATE TRIGGER')?!line.endsWith('END;'):!line.endsWith(';'))continue;
    statements.push(current.trim());
    current='';
  }
  if(current)throw Error('Неполный SQL.');
  return new Map([['worker.js',code],['schema.sql',statements.map((s,i)=>'-- '+(i+1)+'\n'+s).join('\n\n')+'\n']]);
}
if(import.meta.main){
  const [dir,option]=process.argv.slice(2);
  if(!dir||option&&option!=='--check')throw Error('Укажите отдельную папку.');
  if(!option)mkdirSync(dir);
  for(const [name,text] of dashboard()){
    const path=join(dir,name);
    if(!option)writeFileSync(path,text,{flag:'wx'});
    if(readFileSync(path,'utf8')!==text)throw Error('Не совпадает '+name);
    console.log(name,Buffer.byteLength(text),'байт');
  }
}
