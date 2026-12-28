// Локальная подготовка двух независимых артефактов. Ничего не отправляет в облако.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {boardBundle} from './board.mjs';
import {smsPage} from './sms-consent.mjs';
import {bundleWorker} from './dashboard.mjs';

// В сборке без реквизитов меню показывает только доступные документы.
export function addSiteInfo(files,info){
  const read=name=>readFileSync(join(info,name),'utf8');
  const index=files.get('index.html').toString();
  const version=index.match(/v\/[a-f0-9]{20}\//)?.[0];
  const css=read('footer.css').trim();
  const page=read('requisites.html').replaceAll(/v\/[a-f0-9]{20}\//g,version);
  if(!version||!page.includes(version+'style.css')||/__[A-Z_]+__/.test(page)||
     !['seller','tariffs','agreement'].every(id=>page.includes('id="'+id+'"'))||
     !page.includes('</header>')||!page.includes('</main>')||
     !css.startsWith('<style')||!css.endsWith('</style>'))
    throw Error('Проверьте страницу реквизитов и стили.');
  // В публичный выпуск из оформления стенда берём только логотипы учебных заведений.
  const logos=css.match(/^\.place-mark\[data-school="[a-z0-9-]+"\]\{background-image:url\(data:image\/(?:png|jpeg|webp);base64,[\w+/=]+\)\s*;?\}(?:\.place-mark\[data-school="[a-z0-9-]+"\] svg\{visibility:hidden\})?/gm)||[];
  const style=index.includes('data-deployment="review"')?css:'<style>'+logos.join('\n')+'</style>';
  const credits=files.get(version+'credits.html').toString().split('<h1>Лицензии</h1>')[1]?.split('</main>')[0];
  if(!credits?.includes('assets/Box-UI-LICENSE.txt'))throw Error('Не найден раздел лицензий.');
  const nav='<nav class="documents" aria-label="Разделы документов">'+
    '<a href="#licenses">Лицензии</a><a href="#seller">Реквизиты</a><a href="#tariffs">Услуги</a>'+
    '<a href="#agreement">Пользовательское соглашение</a></nav>';
  const documents=page.replaceAll('Реквизиты и услуги','Лицензии и документы')
    .replace('</header>',nav+'</header>')
    .replace('</main>',()=>'<section id="licenses"><h2>Лицензии</h2>'+
      credits.replaceAll('href="assets/','href="'+version+'assets/').replaceAll('<h2>','<h3>').replaceAll('</h2>','</h3>')+
      '</section></main>');
  const links='<link rel="help" href="/requisites.html">';
  const html=index.replace('</head>',()=>links+'\n'+style+'\n</head>');
  if(!html.includes(links))throw Error('Изменился шаблон сайта.');
  files.set('index.html',Buffer.from(html));
  files.set('requisites.html',Buffer.from(documents));
}

export async function freeRelease(origin,dir,info,{phone=false}={}){
  const {files,hosting}=boardBundle(origin,{phone});
  const worker=await bundleWorker({freeOnly:true,phone});
  const index=files.get('index.html').toString();
  const version=index.match(/v\/[a-f0-9]{20}\//)?.[0];
  if(!version||!files.has(version+'assets/app.js'))throw Error('Не найдена версия интерфейса.');
  if(info)addSiteInfo(files,info);
  if(info&&phone)files.set('sms.html',smsPage(files.get('requisites.html')));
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
