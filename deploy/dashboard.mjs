// Сборка одного модуля Cloudflare из тех же импортов, что у локального API.
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {communities} from '../src/communities.mjs';

const read=file=>readFileSync(new URL(file,import.meta.url),'utf8');
const root=fileURLToPath(new URL('../',import.meta.url));
export async function bundleWorker({freeOnly=false,phone=false}={}){
  const result=await build({
    absWorkingDir:root,
    stdin:{contents:"export {default} from './deploy/worker/"+(phone?'phone':'worker')+".mjs';",resolveDir:root},
    bundle:true,format:'esm',platform:'neutral',target:'es2022',charset:'utf8',write:false,
    plugins:[{name:'cloudflare',setup(builder){
      if(freeOnly)builder.onLoad({filter:/\/worker\/payments\.mjs$/},()=>({
        contents:read('worker/free.mjs')
      }));
      // Валидации нужны только идентификаторы, без логотипов и данных браузера.
      builder.onLoad({filter:/\/src\/communities\.mjs$/},()=>({
        contents:'export const communities='+JSON.stringify(communities.map(({id})=>({id})))
      }));
      builder.onLoad({filter:/\/server\/jpeg\.mjs$/},()=>({
        contents:"import {Invalid} from '../src/validation.mjs'; export function jpeg(){throw new Invalid('Передайте пиксели обложки.');}"
      }));
    }}]
  });
  const code=result.outputFiles[0].text;
  if(/^import |node:|require\(|process\.env|localStorage|document\./m.test(code))
    throw Error('Проверьте зависимости Worker.');
  return code;
}
const code=await bundleWorker();
export function dashboard(){
  const sql=['0001_initial','0002_review','0003_payments'].map(name=>read('worker/migrations/'+name+'.sql')).join('\n');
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
