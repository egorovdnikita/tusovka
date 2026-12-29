// API браузера не показывает фактический маршрут до создания подписки.
// Эти признаки сужают поддержку до проверенных приложений, но не доказывают страну доставки.
export function browserChannel(ua,brands,standalone=false,touchPoints=0){
  if(!ua||/Edg|OPR|YaBrowser|SamsungBrowser|Vivaldi|Telegram|Instagram|FBAV|; wv\)/i.test(ua))return '';
  if(/iPhone|iPad|iPod/.test(ua)||(/Macintosh/.test(ua)&&touchPoints>1))
    return standalone&&/AppleWebKit/.test(ua)?'apple':'';
  if(/Macintosh/.test(ua)&&/Version\/\d+.*Safari\//.test(ua)&&!/Chrom/.test(ua))return 'apple';
  if(/Firefox\/\d+/.test(ua)&&!/Android|Mobile/.test(ua))return 'mozilla';
  if(/Chrome\/\d+/.test(ua)&&brands?.some(b=>b.brand==='Google Chrome'))return 'google';
  return '';
}
export function allowed(push,channel,version){
  return !!channel&&!!version&&push?.consent===version&&Array.isArray(push.providers)&&
    push.providers.includes(channel)&&typeof push.key==='string'&&/^B[A-Za-z0-9_-]{86}$/.test(push.key);
}
function endpointChannel(endpoint){
  if(typeof endpoint!=='string'||endpoint.length>1600||endpoint.includes('..'))return '';
  const match=/^https:\/\/([a-z0-9.-]+)\/([a-zA-Z0-9_:/=+.-]{12,})$/.exec(endpoint);
  if(!match)return '';
  const [,host,path]=match;
  if(host==='web.push.apple.com')return 'apple';
  if(host==='fcm.googleapis.com'&&path.startsWith('fcm/send/'))return 'google';
  if(host==='updates.push.services.mozilla.com'&&path.startsWith('wpush/'))return 'mozilla';
  return '';
}
const vapidBytes=key=>Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const paused=()=>Object.assign(new Error('Этот способ доставки пока недоступен.'),{code:'pushPaused'});
export async function activate({push,channel,version,confirmed,permission,recheck,register,save}){
  if(!confirmed||!allowed(push,channel,version))throw paused();
  if(await permission()!=='granted')return false;
  // Пользователь может долго держать разрешение открытым. Перепроверяем допуск до subscribe.
  const fresh=await recheck();
  if(!allowed(fresh,channel,version)||fresh.key!==push.key)throw paused();
  const worker=await register();
  if(!worker?.active)throw paused();
  const key=vapidBytes(fresh.key);
  const prev=await worker.pushManager.getSubscription();
  if(prev&&String(new Uint8Array(prev.options.applicationServerKey))!==String(key))await prev.unsubscribe();
  const sub=await worker.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
  try{
    if(endpointChannel(sub.endpoint)!==channel)throw paused();
    await save(sub.endpoint);
    return true;
  }catch(error){
    if(prev?.endpoint!==sub.endpoint)await sub.unsubscribe().catch(()=>{});
    throw error;
  }
}

// Не создаёт подписку. При временной ошибке браузера пользователь сохраняет возможность отключить её вручную.
export async function revoked(permission,registration){
  if(permission==='denied'||permission==='default')return true;
  if(permission!=='granted')return false;
  try{
    const worker=await registration();
    return !!worker?.pushManager&&(await worker.pushManager.getSubscription())===null;
  }catch{return false;}
}
