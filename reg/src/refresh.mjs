// Одно чтение на наблюдателя. Вкладки не обмениваются данными, правами или таймерами.
function retryDelay(error,attempt){
  const value=error.retryAfter?.trim();
  const retryMs=value && /^\d+$/.test(value)?Number(value)*1000:Date.parse(value)-Date.now();
  const minimum=error.status===429?60000:0;
  return Math.max(minimum,retryMs||0,[5000,15000,60000,300000][Math.min(attempt,3)]);
}

export function watchRefresh({read,onData,onClear,onError,win=window,doc=document,signal,detail=false,onIdle}){
  let active,timer,stamp,finished,started,retryAt=0,attempt=0,successes=0;
  let transportFailure=false,away=false,offline=win.navigator.onLine===false,stopped=false,paused=false;
  let idle=false,idleTimer;
  const canShow=()=>!stopped&&!idle&&!doc.hidden&&!away&&!offline&&!signal?.aborted;
  // Не расходуем лимит на карточку, оставленную на экране без присмотра.
  function activity(){
    if(!detail||!canShow())return;
    clearTimeout(idleTimer);
    idleTimer=setTimeout(()=>{
      idle=true;
      clear();
      onClear(false);
      onIdle?.();
    },180000);
  }
  function cancel(){
    clearTimeout(timer);
    const old=active;
    active=null;
    old?.abort();
  }
  function clear(){
    cancel();
    stamp=finished=undefined;
    successes=0;
  }
  function schedule(delay){
    clearTimeout(timer);
    timer=setTimeout(load,Math.min(delay,2147483647));
  }
  async function load(){
    if(!canShow()||active)return;
    // Даже при частых переключениях и ручных повторах соблюдаем паузу сервера.
    const wait=Math.max(retryAt,(started??-1000)+1000)-Date.now();
    if(wait>0)return schedule(wait);
    clearTimeout(timer);
    started=Date.now();
    const controller=active=new AbortController();
    try{
      const result=await read(controller.signal,stamp);
      if(active!==controller||!canShow())return;
      stamp=result.stamp;
      if(!result.unchanged)onData(result.items,result.next);
      finished=Date.now();
      transportFailure=false;
      attempt=retryAt=0;
      successes++;
      // Быстрая проверка только в открытой карточке участника. Лента и опрос
      // отметок прибытия сохраняют прежний интервал.
      schedule(detail&&result.items?.participating?Math.max(0,5000-(finished-started)):detail?30000:45000);
    }catch(error){
      if(active!==controller||!canShow())return;
      clear();
      if([401,403].includes(error.status)||(detail&&error.status===404))stop();
      else{
        onClear(false);
        transportFailure=!error.status&&!error.retryAfter;
        const delay=retryDelay(error,attempt++);
        retryAt=Date.now()+delay;
        schedule(delay);
      }
      onError(error);
    }finally{
      if(active===controller)active=null;
    }
  }
  function visibility(){
    if(stopped||idle)return;
    if(!canShow()){
      clearTimeout(idleTimer);
      idleTimer=undefined;
      paused=true;
      clear();
      onClear(offline);
    }else if(paused||finished===undefined){
      paused=false;
      if(!idleTimer)activity();
      load();
    }
  }
  const events={
    ...(detail?{pointerdown:activity,keydown:activity,wheel:activity}:{}),
    pagehide:()=>{away=true;visibility();},
    pageshow:()=>{away=false;visibility();},
    offline:()=>{offline=true;visibility();},
    online:()=>{
      if(offline&&transportFailure)retryAt=0;
      offline=false;
      visibility();
    },
    focus:()=>{if(finished===undefined||Date.now()-finished>=60000)load();}
  };
  function stop(){
    if(stopped)return;
    stopped=true;
    clearTimeout(idleTimer);
    clear();
    doc.removeEventListener('visibilitychange',visibility);
    for(const [name,fn] of Object.entries(events))win.removeEventListener(name,fn);
    signal?.removeEventListener('abort',stop);
    onClear(false);
  }
  doc.addEventListener('visibilitychange',visibility);
  for(const [name,fn] of Object.entries(events))win.addEventListener(name,fn);
  signal?.addEventListener('abort',stop,{once:true});
  if(signal?.aborted)stop();else visibility();
  return {refresh(){
    idle=false;
    activity();
    return load();
  },stop,canShow,invalidate(){
    stamp=undefined;
    if(active||detail){
      cancel();
      if(canShow())schedule(1000);
    }
  }};
}
