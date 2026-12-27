// Контракт для будущего клиента. Не включён в dist. Выдачи и постоянного хранения токенов нет.
export function pilotClient({origin,authorization,send,signal}){
  const host=new URL(origin);
  if(host.protocol!=='https:'||host.origin!==origin||typeof send!=='function'||typeof authorization!=='function')
    throw Error('Нужны точный HTTPS-адрес API, транспорт и способ получения доступа.');
  const root='/api/meetings';
  function path(item){
    if(!/^[a-f0-9-]{36}$/.test(item.id))throw Error('Проверьте идентификатор встречи.');
    return root+'/'+item.id;
  }
  async function request(endpoint,method='GET',payload,version,photo=false,abort){
    const token=await authorization();
    if(typeof token!=='string'||!/^[0-9a-f]{64}$/.test(token)||signal?.aborted)throw expired();
    abort?.throwIfAborted();
    const headers={Authorization:'Bearer '+token};
    const timeout=AbortSignal.timeout(10000);
    if(payload!==undefined)headers['Content-Type']='application/json';
    if(version!==undefined)headers['If-Match']='"'+version+'"';
    const res=await send(new Request(origin+endpoint,{
      method,headers,body:JSON.stringify(payload),credentials:'omit',redirect:'error',mode:'cors',
      referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.any([signal,timeout,abort].filter(Boolean))
    }));
    if(res.status===204&&method==='DELETE')return;
    if(res.ok&&photo&&['image/jpeg','image/bmp'].includes(res.headers.get('Content-Type')))return res.blob();
    const result=await res.json().catch(()=>null);
    if(!res.ok||!result||photo||method==='DELETE'){
      const error=Error(result?.error||'Нет корректного ответа API.');
      error.status=res.status;
      error.retryAfter=res.headers.get('Retry-After');
      throw error;
    }
    return result;
  }
  async function mapSnapshot(previous,abort){
    const items=new Map();
    let cursor,stamp;
    for(let page=0;page<25;page++){
      const url='/api/map'+(cursor?'?before='+encodeURIComponent(cursor):'');
      const result=await request(url,'GET',undefined,undefined,false,abort);
      abort?.throwIfAborted();
      if(!Array.isArray(result.items)||result.items.length>20||!/^[a-f0-9]{64}$/.test(result.stamp))
        throw Error('Ошибка формата карты.');
      if(page===0){
        stamp=result.stamp;
        if(stamp===previous)return {stamp,unchanged:true};
      }else if(stamp!==result.stamp)throw Error('Карта изменилась. Обновляем заново.');
      for(const item of result.items){
        path(item);
        if(item.listed!==true||items.has(item.id)||!Array.isArray(item.point)||item.point.length!==2||
          !item.point.every(Number.isFinite))throw Error('Некорректная метка.');
        items.set(item.id,item);
      }
      if(result.next===null)return {stamp,items:[...items.values()]};
      if(!result.next||result.items.at(-1)?.id!==result.next)throw Error('Ошибка продолжения карты.');
      cursor=result.next;
    }
    throw Error('Превышен размер карты пилота.');
  }
  return {
    queue:()=>request('/api/review'),
    decide:(id,version,decision)=>request('/api/review','POST',{id,version,decision}),
    board:(id,abort)=>request(id?path({id}).replace(root,'/api/board'):'/api/board','GET',undefined,undefined,false,abort),
    session:()=>request('/api/session'),
    logout:()=>request('/api/session','DELETE'),
    mapSnapshot,
    mapItems:async abort=>(await mapSnapshot(undefined,abort)).items,
    async list(cursor,abort){
      const result=await request(root+(cursor?'?before='+encodeURIComponent(cursor):''),'GET',undefined,undefined,false,abort);
      if(!Array.isArray(result.items)||result.items.length>20||
        !(result.next===null||typeof result.next==='string'))throw Error('Ошибка формата ленты.');
      return result;
    },
    read:(item,abort)=>request(path(item),'GET',undefined,undefined,false,abort),
    save:(input,item)=>item?request(path(item),'PUT',input,item.version):request(root,'POST',input),
    remove:item=>request(path(item),'DELETE',undefined,item.version),
    interest:(item,liked)=>request(path(item)+'/interest','POST',{liked}),
    report:(item,reason)=>request(path(item)+'/reports','POST',{reason},item.version),
    // Адрес строится здесь. Токен не уходит по ссылке, полученной из карточки.
    photo:item=>request(path(item)+'/photo?v='+encodeURIComponent(item.version),'GET',undefined,undefined,true)
  };
}

const expired=()=>Object.assign(Error('Сессия завершена. Войдите снова.'),{status:401});

// Одна вкладка и один участник. Вызывающая сторона очищает карточки, черновики
// и blob URL в onClear. Никаких автоматических повторов изменения данных.
export async function openPilotSession({origin,send,token,onClear,visitor=false}){
  if(typeof onClear!=='function')throw Error('Нужна очистка личных данных.');
  const controller=new AbortController();
  const {signal}=controller;
  const {session,logout:unused,...methods}=pilotClient({origin,send,authorization:()=>token,signal});
  const started=Date.now();
  // До конца 90-го дня по Якутску, два часа встречи и 14 суток после.
  const lifetime=visitor?105*86400000+7200000:900000;
  let deadline=started+lifetime,timer,moderator=false;
  function discard(event){
    if(signal.aborted)return;
    token=null;
    clearTimeout(timer);
    globalThis.removeEventListener?.('pagehide',discard);
    const preserve=event?.type==='pagehide'||(visitor&&event?.type==='deadline');
    // Отмена проверки при уходе со страницы не равна ответу 401 от Worker.
    controller.abort(visitor&&preserve?undefined:expired());
    onClear(preserve);
  }
  // Срок мог измениться в другой вкладке. Таймер очищает экран, но только
  // отказ сервера или явный выход удаляет сохранённый доступ посетителя.
  function schedule(){
    const left=deadline-Date.now();
    if(left<=0)return discard({type:'deadline'});
    timer=setTimeout(schedule,Math.min(left,2147483647));
    timer.unref?.();
  }
  function check(){
    if(Date.now()>=deadline)discard({type:'deadline'});
    signal.throwIfAborted();
  }
  async function run(operation,...args){
    check();
    try{
      const data=await operation(...args);
      check();
      return data;
    }catch(error){
      if(error.status===401)discard();
      check();
      throw error;
    }
  }
  globalThis.addEventListener?.('pagehide',discard,{once:true});
  try{
    const {remainingMs,moderator:role,visitor:anonymous}=await run(session);
    if((anonymous===true)!==visitor || (visitor&&role))throw expired();
    moderator=role===true;
    if(!Number.isInteger(remainingMs)||remainingMs<1||remainingMs>lifetime)throw expired();
    deadline=started+remainingMs;
    check();
    schedule();
  }catch(error){
    discard();
    throw error;
  }
  async function logout(){
    check();
    const current=token;
    let cleanupFailed=false;
    // Ошибка при очистке интерфейса не должна отменять отзыв.
    try{discard();}catch{cleanupFailed=true;}
    try{
      await pilotClient({origin,send,authorization:()=>current}).logout();
    }catch(error){
      if(error.status!==401)throw Error(cleanupFailed
        ?'Закройте вкладку. Очистка экрана и отзыв на сервере не подтверждены.'
        :'Локальный выход выполнен. Отзыв на сервере не подтверждён.');
    }
    if(cleanupFailed)throw Error('Сессия закрыта. Не удалось очистить экран. Закройте вкладку.');
  }
  const api=Object.fromEntries(Object.entries(methods).map(([name,method])=>[name,(...args)=>run(method,...args)]));
  return {...api,signal,discard,logout,moderator};
}
