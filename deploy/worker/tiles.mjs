import {localRequest,readTile} from '../../server/tile-data.mjs';
import {charge} from './quota.mjs';
import {digest,protection,fail,missing} from './storage.mjs';

export function mapMode(env){
  if(env.PUBLIC_BOARD!=='enabled'||env.SITE_ORIGIN!==env.YANDEX_TILES_ORIGIN||
     env.YANDEX_TILES!=='enabled'||typeof env.YANDEX_TILES_KEY!=='string'||
     !/^[a-zA-Z0-9_-]{8,160}$/.test(env.YANDEX_TILES_KEY))return '';
  return env.YANDEX_PICKER==='enabled'?'pick':'view';
}

export async function mapTile(req,url,env,now,transport=fetch){
  if(!mapMode(env))missing();
  if(req.method!=='GET')fail(405,'Метод недоступен.');
  if(url.search||req.body||req.headers.has('authorization'))fail(400,'Лишние параметры карты.');
  const tile=localRequest(url.pathname.slice('/api/tiles/'.length));
  if(!tile)missing();
  const ip=req.headers.get('cf-connecting-ip');
  if(!ip||!/^[a-f0-9:.]{3,45}$/i.test(ip))fail(503,'Карта недоступна.');
  const actor=await digest(Math.floor(now/86400000)+'|'+ip);
  await charge(env.DB,actor,now,'tile');
  // Собираем запрос заново. Никогда не возвращаем URL, заголовки или текст ошибки поставщика.
  try{
    const target=new URL(tile.endpoint);
    target.search=new URLSearchParams({...tile.params,apikey:env.YANDEX_TILES_KEY});
    const response=await transport(target.toString(),{
      headers:{Accept:'image/png',Referer:env.SITE_ORIGIN+'/'},
      redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)
    });
    // При отказе поставщика останавливаем новые запросы со всех вкладок на минуту.
    if([401,403,429].includes(response.status)){
      await response.body?.cancel();
      await env.DB.prepare("UPDATE budgets SET minute=max(minute,?),used=5 WHERE bucket='tiles:burst'")
        .bind(Math.floor(now/250)+240).run();
      return new Response(null,{status:429,headers:{...protection,'Retry-After':'61'}});
    }
    return new Response(await readTile(response),{headers:{...protection,'Content-Type':'image/png'}});
  }catch{
    fail(502,'Карта недоступна.');
  }
}
