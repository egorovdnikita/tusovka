// Только локальная упаковка. В ZIP нет готовой цели для firebase deploy до выбора Worker.
import {join,resolve,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {readFileSync,writeFileSync,mkdtempSync,mkdirSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {boardBundle,buildBoard,logoDigest} from './board.mjs';
import {sha} from './configure.mjs';

const read=file=>readFileSync(new URL(file,import.meta.url));
const probe='https://preview.example.workers.dev';
export function archiveFiles(){
  const {files,hosting}=boardBundle(probe);
  const content=new Map();
  for(const [path,data] of files){
    const name=path.replace(/^v\/[a-f0-9]{20}\//,'');
    if(name==='index.html')content.set(name,Buffer.from(data.toString().replaceAll(/v\/[a-f0-9]{20}\//g,'__VERSION__/')));
    else if(name==='src/connection.mjs')content.set(name,Buffer.from(data.toString().replace(probe,'__WORKER_ORIGIN__')));
    else content.set(name,data);
  }
  content.set('hosting.json',Buffer.from(JSON.stringify({hosting},null,2).replace(probe,'__WORKER_ORIGIN__')+'\n'));
  const manifest=[...content].map(([name,data])=>[name,sha(data)]);
  const setup=read('configure.mjs').toString()+'\nawait configure('+JSON.stringify(manifest,null,2)+');\n';
  const archive=new Map([['configure.mjs',Buffer.from(setup)]]);
  for(const [name,bytes] of content)archive.set('template/'+name,bytes);
  const all=Buffer.concat([...archive.values()]);
  // Пакет статического сайта не должен содержать исходные фото и тестовые вложения.
  for(const [name,bytes] of archive){
    if(!/\.(?:html|css|m?js|json)$/.test(name))continue;
    const text=bytes.toString();
    if(/data:image\/(?:jpeg|jpg|webp|gif|bmp);base64,[a-z0-9+/]{20,}/i.test(text)||
       /fixture-only|YANDEX_TILES_KEY|\.env\.local|\.dev\.vars|\.figma\.com/i.test(text))
      throw Error('Проверьте вложения и локальные настройки.');
    for(const [,data] of text.matchAll(/data:image\/png;base64,([A-Za-z0-9+/=]{20,})/g))
      if(name!=='template/src/api.mjs'||sha(Buffer.from(data,'base64'))!==logoDigest)
        throw Error('Неизвестный PNG в пакете.');
  }
  if(/[\w.%+-]+@[\w.-]+\.[a-z]{2,}|(?:t\.me|telegram\.me|chat\.whatsapp\.com)\/[\w+-]{2,}|(?:\+7|\b8)[\s()-]*\d{3}[\s()-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}\b/i.test(all.toString()))
    throw Error('Проверьте контакты в архиве.');
  if([...archive.keys()].some(name=>!/^[-A-Za-z0-9_./]+\.(?:css|html|js|mjs|woff2|txt|json)$/.test(name)||name.includes('..'))||
    /-----BEGIN [A-Z ]*PRIVATE KEY|\/Users\/|localhost:\d|127\.0\.0\.1:\d|github_pat_|AIza[\w-]{35}|(?:api_?key|token|secret)\s*[:=]\s*["'][a-z0-9_-]{20,}|\b[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\b|access_grants|\.sqlite\b|https:\/\/[\w.-]+\.workers\.dev/i.test(all.toString()))
    throw Error('Проверьте посторонние файлы, локальные данные или секреты в сборке.');
  return archive;
}

export function pack(file,check=false){
  const path=resolve(file);
  const files=archiveFiles();
  const work=mkdtempSync(join(tmpdir(),'tusovka-hosting-'));
  if(!check){
    if(existsSync(path))throw Error('Сохраните новый пакет под другим именем.');
    for(const [name,data] of files){
      mkdirSync(dirname(join(work,name)),{recursive:true});
      writeFileSync(join(work,name),data,{flag:'wx'});
    }
    execFileSync('zip',['-Xq',path,...files.keys()],{cwd:work});
  }
  // Проверяем состав до извлечения и сравниваем каждый файл с локальной сборкой.
  const list=execFileSync('unzip',['-Z1',path],{encoding:'utf8'}).trim().split('\n');
  if(JSON.stringify(list)!==JSON.stringify([...files.keys()]))throw Error('Неверный состав ZIP.');
  const out=join(work,'check');
  mkdirSync(out);
  execFileSync('unzip',['-q',path],{cwd:out});
  for(const [name,bytes] of files)
    if(!readFileSync(join(out,name)).equals(bytes))throw Error('ZIP не совпадает с исходниками.');
  execFileSync(process.execPath,['configure.mjs',probe],{cwd:out});
  const size=buildBoard(probe,join(out,'site'),true);
  return {entries:list.length,publicFiles:size,sha256:sha(readFileSync(path))};
}
if(import.meta.main){
  const [file,flag]=process.argv.slice(2);
  if(!file?.endsWith('.zip')||flag&&flag!=='--check')throw Error('Укажите ZIP и при необходимости --check.');
  console.log(pack(file,!!flag));
}
