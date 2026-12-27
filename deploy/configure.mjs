// Одноразовая настройка Firebase Hosting. Никаких сетевых запросов и публикации.
import {createHash} from 'node:crypto';
import {dirname,join} from 'node:path';
import {readFileSync,writeFileSync,lstatSync,mkdirSync} from 'node:fs';
import {createInterface} from 'node:readline/promises';

export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export const workerAddress=origin=>typeof origin==='string' &&
  /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.workers\.dev$/.test(origin);

export function versionPath(assets){
  const hash=createHash('sha256');
  for(const [name,bytes] of assets)hash.update(name).update(bytes);
  return 'v/'+hash.digest('hex').slice(0,20)+'/';
}

export async function configure(manifest){
  let origin=process.argv[2];
  if(!origin&&process.stdin.isTTY){
    const terminal=createInterface({input:process.stdin,output:process.stdout});
    try{origin=await terminal.question('Вставьте только HTTPS-адрес своего Worker без /api и без ключей: ');}
    finally{terminal.close();}
  }
  origin=origin?.trim().replace(/\/$/,'');
  if(!workerAddress(origin)||process.argv.length>3)throw Error('Нужен адрес вида https://имя.поддомен.workers.dev');
  const files=new Map();
  for(const [name,hash] of manifest){
    const path=join('template',name);
    if(!lstatSync(path).isFile())throw Error('Недопустимый файл.');
    const bytes=readFileSync(path);
    if(sha(bytes)!==hash)throw Error('Содержимое архива изменилось.');
    files.set(name,bytes);
  }
  function take(name){
    const text=files.get(name).toString();
    files.delete(name);
    return text;
  }
  const config=take('hosting.json').replace('__WORKER_ORIGIN__',origin);
  const index=take('index.html');
  const connection='src/connection.mjs';
  files.set(connection,Buffer.from(files.get(connection).toString().replace('__WORKER_ORIGIN__',origin)));
  const prefix=versionPath(files);
  if(!config.includes('connect-src '+origin+';')||!files.get(connection).includes(JSON.stringify(origin)))
    throw Error('Не удалось задать адрес API.');
  // Никаких файлов из рабочей папки. firebase.json появляется только после проверки.
  mkdirSync('site');
  const output=new Map([['public/index.html',Buffer.from(index.replaceAll('__VERSION__/',prefix))]]);
  for(const [name,data] of files)output.set('public/'+prefix+name,data);
  output.set('firebase.json',Buffer.from(config));
  for(const [name,bytes] of output){
    const file=join('site',name);
    mkdirSync(dirname(file),{recursive:true});
    writeFileSync(file,bytes,{flag:'wx'});
    if(!readFileSync(file).equals(bytes))throw Error('Ошибка записи.');
  }
  console.log('Проверено файлов сайта:',output.size-1,'· API',origin,'· публикация не запускалась.');
}
