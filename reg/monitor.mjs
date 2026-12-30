import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

export async function monitor(origin,request=fetch){
  if(!/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(origin||''))throw Error('Не указан адрес сайта');
  const stamp='?check='+Date.now();
  async function read(path,label,options={}){
    try {
      const response=await request(origin+path,{redirect:'error',signal:AbortSignal.timeout(12000),...options});
      if(response.status!==200)throw Error();
      return {headers:response.headers,bytes:Buffer.from(await response.arrayBuffer())};
    } catch {throw Error('Нет ответа или ошибка HTTP — '+label);}
  }
  const html=(await read('/'+stamp,'главная')).bytes.toString();
  const revision=html.match(/name="build-revision" content="([a-f0-9]{40})"/)?.[1];
  if(!revision)throw Error('Не найдена версия сайта');
  const assets=[...html.matchAll(/(?:href|src)="(tusovka-[a-f0-9]{12}\.(css|js))" integrity="sha384-([a-zA-Z0-9+/]{64})"/g)];
  for(const ext of ['css','js']){
    const asset=assets.find(m=>m[2]===ext);
    if(!asset)throw Error('Нет ссылки на '+ext);
    const {bytes}=await read('/'+asset[1],ext);
    if(createHash('sha384').update(bytes).digest('base64')!==asset[3])throw Error('Нарушена целостность '+ext);
  }
  const {headers,bytes}=await read('/auth-api/session','вход и база',{
    method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{"checkBoard":true}'
  });
  if(!headers.get('cache-control')?.includes('no-store')||headers.get('cross-origin-resource-policy')!=='same-origin'
     ||!headers.get('strict-transport-security')?.includes('max-age='))throw Error('Изменились защитные заголовки API');
  let s;
  try {s=JSON.parse(bytes);}catch{throw Error('Неверный формат ответа API');}
  if(s?.revision!==revision||s.user!==null||s.active!==true)throw Error('Главная и сервер входа не согласованы');
  for(const [flag,label] of Object.entries({boardReady:'лента',documentsReady:'документы',moderationReady:'модерация',
    mailReady:'настройка почты',retentionReady:'автоматическая очистка',deletionLogReady:'журнал удаления',backupReady:'копия, пробное восстановление или выгрузка в настроенное хранилище'})){
    if(s[flag]!==true)throw Error('Не пройдена проверка — '+label);
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  for(let attempt=1;attempt<=3;attempt++){
    try {
      await monitor(process.env.REG_ORIGIN);
      console.log('Сайт, файлы, API, лента, документы, настройки почты, модерации, очистка и проверенная копия в порядке.');
      break;
    } catch(error){
      console.error('Проверка '+attempt+': '+error.message);
      if(attempt===3)process.exitCode=1;
      else await delay(15000);
    }
  }
}
