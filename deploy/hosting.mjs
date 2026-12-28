// Публичный выпуск без серверной регистрации. Исходники фотографий и реквизиты
// остаются вне Git. Берём только два уже опубликованных и проверенных файла.
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {boardBundle} from './board.mjs';
import {smsPage} from './sms-consent.mjs';
import {sha} from './configure.mjs';

const artHash='90f3c5565f94548572bde23c0cabeee8585e88dd852ad89e03d94bab7b514507';
const docsHash='2afe48a5afd89cf6b16b5c7857d1ec8f13b36272eb1017f85f46f8fc786ba629';
const versionPattern=/v\/[a-f0-9]{20}\//g;

export function hostingBundle(origin,art,docs){
  const template=docs.toString().replaceAll(versionPattern,'v/current/');
  if(sha(art)!==artHash||sha(template)!==docsHash)
    throw Error('Оформление или документы изменились. Проверьте файлы перед выпуском.');
  const {files,hosting}=boardBundle(origin,{showSamples:true});
  const index=files.get('index.html').toString();
  const version=index.match(versionPattern)?.[0];
  if(!version||!index.includes('</head>')||!index.includes('data-deployment="board"')||
    /data-phone=|data-fixture=/.test(index)||!files.has(version+'assets/app.js'))
    throw Error('Проверьте режим сборки сайта.');
  files.set('meeting-art.css',art);
  files.set('requisites.html',Buffer.from(template.replaceAll('v/current/',version)));
  files.set('sms.html',smsPage(files.get('requisites.html')));
  const links='<link rel="help" href="/requisites.html">\n<link rel="stylesheet" href="/meeting-art.css?v='+artHash.slice(0,16)+'">';
  files.set('index.html',Buffer.from(index.replace('</head>',links+'\n</head>')));
  return {files,hosting};
}

async function download(url){
  const response=await fetch(url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error('Ошибка Hosting '+response.status+' '+url.pathname);
  return Buffer.from(await response.arrayBuffer());
}

if(import.meta.main){
  const {FIREBASE_PROJECT,WORKER_ORIGIN}=process.env;
  if(!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(FIREBASE_PROJECT||''))throw Error('Проверьте проект Firebase.');
  const base=new URL('https://'+FIREBASE_PROJECT+'.web.app/');
  const [out,source]=process.argv.slice(2);
  const read=name=>source?readFileSync(join(source,name)):download(new URL(name,base));
  const [art,docs]=await Promise.all(['meeting-art.css','requisites.html'].map(read));
  const {files,hosting}=hostingBundle(WORKER_ORIGIN,art,docs);
  mkdirSync(out);
  writeFileSync(join(out,'firebase.json'),JSON.stringify({hosting},null,2)+'\n',{flag:'wx'});
  for(const [name,bytes] of files){
    const path=join(out,'public',name);
    mkdirSync(dirname(path),{recursive:true});
    writeFileSync(path,bytes,{flag:'wx'});
  }
  console.log('Файлов для Hosting',files.size);
}
