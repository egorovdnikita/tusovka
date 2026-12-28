// Готовим отдельный выпуск для Apache + PHP. Ничего не отправляем в сеть.
import {join} from 'node:path';
import {readFileSync,mkdirSync,writeFileSync,copyFileSync,renameSync,existsSync} from 'node:fs';
import {freeRelease} from './free-release.mjs';

export async function regRelease(site,api,out,info){
  if(!/^https:\/\/([a-z0-9-]+\.)+[a-z]{2,}$/.test(site)||site===api||!out||!info)
    throw Error('Укажите HTTPS-адрес сайта, отдельного Worker, новую папку и папку документов.');
  await freeRelease(api,out,info,{phone:true});
  const root=join(out,'www',new URL(site).hostname);
  const priv=join(out,'tusovka-private');
  mkdirSync(join(out,'www'));
  mkdirSync(priv,{mode:0o700});
  renameSync(join(out,'site/public'),root);
  if(!existsSync(join(root,'sms.html')))throw Error('Нужна страница согласия.');
  const {hosting}=JSON.parse(readFileSync(join(out,'site/firebase.json'),'utf8'));
  const headers=hosting.headers[0].headers.map(({key,value})=>'Header always set '+key+' "'+value+'"').join('\n');
  const rules=`DirectoryIndex index.html
AddType text/javascript .mjs
${headers}
RewriteEngine On
RewriteCond %{HTTPS} !=on
RewriteRule ^ - [F,L]
RewriteRule ^internal/redeem$ - [E=HTTP_AUTHORIZATION:%{HTTP:Authorization}]
RewriteRule ^(auth-api/(start|verify|profile|session|publication|logout)|internal/redeem)$ entry.php [END]
`;
  writeFileSync(join(root,'.htaccess'),rules,{flag:'wx'});
  const source=file=>new URL('../auth/reg/'+file,import.meta.url);
  copyFileSync(source('entry.php'),join(root,'entry.php'));
  for(const file of ['Accounts.php','Service.php','maintenance.php','schema.sql'])
    copyFileSync(source(file),join(priv,file));
  writeFileSync(join(priv,'config.example.php'),`<?php
return [
    'enable'=>false, 'origin'=>'${site}', 'dailyLimit'=>10,
    'dsn'=>'mysql:host=localhost;dbname=;charset=utf8mb4',
    'user'=>'', 'password'=>'', 'pepper'=>'', 'bridge'=>'',
    'email'=>'', 'apiKey'=>'', 'sender'=>''
];
`,{flag:'wx',mode:0o600});
}

if(import.meta.main){
  await regRelease(...process.argv.slice(2));
  console.log('Выпуск подготовлен. Отправка СМС выключена. Загружать весь каталог в www нельзя.');
}
