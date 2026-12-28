import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';

const dir=process.argv[2];
const project=process.env.FIREBASE_PROJECT;
const paths=readdirSync(dir,{recursive:true,withFileTypes:true}).filter(e=>e.isFile())
  .map(e=>join(e.parentPath,e.name).slice(dir.length+1));
if(!paths.includes('index.html'))throw Error('Не найдена главная страница.');
const urls=['',...paths];
async function verify(host,path){
  const expected=readFileSync(join(dir,path||'index.html'));
  for(let attempt=0;attempt<4;attempt++){
    try{
      const response=await fetch('https://'+host+'/'+path,{
        headers:{'Cache-Control':'no-cache'},redirect:'error',signal:AbortSignal.timeout(12000)
      });
      if(response.ok&&expected.equals(Buffer.from(await response.arrayBuffer())))return;
    }catch{}
    if(attempt<3)await wait(2000*2**attempt);
  }
  throw Error('Проверка не прошла для '+host+'/'+path);
}
for(const domain of ['web.app','firebaseapp.com']){
  for(let i=0;i<urls.length;i+=6)
    await Promise.all(urls.slice(i,i+6).map(path=>verify(project+'.'+domain,path)));
  console.log(domain+' — главная страница и все файлы совпали со сборкой ('+paths.length+').');
}
