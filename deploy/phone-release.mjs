// Готовим файлы, не читаем секреты и не выполняем публикацию.
import {copyFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {dashboard} from './dashboard.mjs';
import {freeRelease} from './free-release.mjs';

export async function phoneRelease(site,api,dir,info){
  if(!/^https:\/\/([a-z0-9-]+\.)+[a-z]{2,}$/.test(site)||site===api||!dir)
    throw Error('Нужны HTTPS-домен сайта, адрес Worker и отдельная папка.');
  await freeRelease(api,dir,info,{phone:true});
  const {hosting}=JSON.parse(readFileSync(join(dir,'site/firebase.json'),'utf8'));
  const headers=hosting.headers[0].headers.map(({key,value})=>'    '+key+' "'+value+'"').join('\n');
  const proxy=`${new URL(site).hostname} {
  header {
${headers}
  }
  @service path /auth-api/* /internal/redeem
  handle @service {
    reverse_proxy 127.0.0.1:8789 {
      header_up X-Real-IP {remote_host}
    }
  }
  handle {
    root * /srv/tusovka/site/public
    header Cache-Control "no-cache"
    @module path *.mjs
    header @module Content-Type "text/javascript; charset=utf-8"
    file_server
  }
}
`;
  writeFileSync(join(dir,'Caddyfile'),proxy,{flag:'wx'});
  writeFileSync(join(dir,'new-d1-only.sql'),dashboard().get('schema.sql'),{flag:'wx'});
  copyFileSync(new URL('./tusovka-auth.service',import.meta.url),join(dir,'tusovka-auth.service'));
  // Отдельный каталог вне public. Для запуска сервиса нужны только модули Node.js.
  for(const file of ['auth/server.mjs','auth/accounts.mjs','auth/sms.mjs','src/identity.js']){
    const path=join(dir,'service',file);
    mkdirSync(join(dir,'service',file.split('/')[0]),{recursive:true});
    copyFileSync(new URL('../'+file,import.meta.url),path);
  }
}
if(import.meta.main){
  const [site,api,dir,info,...extra]=process.argv.slice(2);
  if(extra.length)throw Error('Проверьте параметры сборки.');
  await phoneRelease(site,api,dir,info);
  console.log('Файлы подготовлены локально. СМС и публикация не запускались.');
}
