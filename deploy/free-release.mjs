// Локальная подготовка двух независимых артефактов. Ничего не отправляет в облако.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {boardBundle} from './board.mjs';
import {bundleWorker} from './dashboard.mjs';

export async function freeRelease(origin,dir,info){
  const {files,hosting}=boardBundle(origin);
  const worker=await bundleWorker({freeOnly:true});
  const index=files.get('index.html').toString();
  const version=index.match(/v\/[a-f0-9]{20}\//)?.[0];
  if(!version||!files.has(version+'assets/app.js'))throw Error('Не найдена версия интерфейса.');
  if(info){
    // Только утверждённая страница и две вставки. Не копируем каталог с исходными данными.
    const read=name=>readFileSync(join(info,name),'utf8');
    const footer=read('footer.html').trim(),style=read('footer.css').trim();
    const page=read('requisites.html').replaceAll(/v\/[a-f0-9]{20}\//g,version);
    if(!footer.includes('/requisites.html')||!style.includes('site-info')||
       !page.includes(version+'style.css')||/__[A-Z_]+__/.test(page))
      throw Error('Проверьте готовую страницу реквизитов и подвал.');
    const html=index.replace('</head>',()=>style+'\n</head>').replace('</body>',()=>'\n'+footer+'\n</body>');
    if(!html.includes(footer)||!html.includes(style))throw Error('Изменился шаблон сайта.');
    files.set('index.html',Buffer.from(html));
    files.set('requisites.html',Buffer.from(page));
  }
  const output=new Map([
    ['worker.js',Buffer.from(worker)],
    ['site/firebase.json',Buffer.from(JSON.stringify({hosting},null,2)+'\n')]
  ]);
  for(const [name,data] of files)output.set('site/public/'+name,data);
  mkdirSync(dir);
  for(const [name,data] of output){
    const path=join(dir,name);
    mkdirSync(dirname(path),{recursive:true});
    writeFileSync(path,data,{flag:'wx'});
    if(!readFileSync(path).equals(data))throw Error('Ошибка записи '+name);
  }
  return files.size;
}

if(import.meta.main){
  const [origin,dir,info,...extra]=process.argv.slice(2);
  if(!dir||extra.length)throw Error('Укажите адрес Worker, новый каталог и при необходимости папку с реквизитами.');
  console.log('Бесплатная сборка · файлов сайта',await freeRelease(origin,dir,info));
}
