// Только Telegram из приватного ответа сервера. Никаких ссылок, телефонов и ручных полей.
function telegramName(value){
  return typeof value==='string'&&/^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(value)?value:'';
}
export const telegramErrors={
  telegram:'Подтверди Telegram заново.',
  telegramUnavailable:'Не удалось проверить Telegram. Попробуй позже.',
  telegramExpired:'Срок подтверждения истёк. Запроси новый код.',
  telegramCode:'Код не подошёл. Проверь его в боте.',
  telegramMissing:'Сначала укажи имя пользователя в настройках Telegram.',
  telegramTaken:'Этот Telegram уже привязан к другому профилю.',
  telegramSaveCode:'Подтверди сохранение Telegram кодом из почты.',
  telegramRequired:'Подтверди Telegram заново.'
};

export function validTelegramLink(data){
  return typeof data?.challenge==='string'&&/^[a-f0-9]{64}$/.test(data.challenge)&&
    data.url==='https://t.me/TusovkaTechVerifyBot?start='+data.challenge&&
    Number.isSafeInteger(data.expires)&&data.expires>Date.now();
}

// Отдельный запрос статуса не содержит код. Отмена не затрагивает подтверждение.
export function watchTelegramDelivery({read,expires,finish,doc=document,timers=globalThis}){
  const controller=new AbortController();
  const {signal}=controller;
  let timer,running=false,resume=false,failures=0;
  function stop(){
    timers.clearTimeout(timer);
    doc.removeEventListener('visibilitychange',visible);
    controller.abort();
  }
  function end(state,message){
    stop();
    finish(state,message);
  }
  function visible(){
    if(doc.hidden)return;
    if(running){resume=true;return;}
    timers.clearTimeout(timer);
    poll();
  }
  async function poll(){
    if(signal.aborted)return;
    if(Date.now()>=expires)return end('expired');
    running=true;
    let state;
    try{
      const data=await read(signal);
      state=data?.state;
      failures=0;
    }catch(error){
      if(signal.aborted)return;
      if(error.code==='telegramExpired')return end('expired');
      if(error.status||++failures>=3)return end('unavailable',error.message);
      state='waiting';
    }
    if(signal.aborted)return;
    if(Date.now()>=expires)return end('expired');
    if(state!=='waiting')return end(['accepted','missingUsername','failed'].includes(state)?state:'unavailable');
    running=false;
    timer=timers.setTimeout(poll,resume?0:3500);
    resume=false;
  }
  doc.addEventListener('visibilitychange',visible);
  poll();
  return stop;
}

// У прежнего API нет telegramAvailable, а введённое вручную имя не подтверждено.
export function telegramAccess(account,meeting=false){
  if(!account.user?.id||account.contactsEnabled!==true||account.checking||account.error||
    (account.expires!=null&&!(account.expires>Date.now())))return null;
  if(account.telegramAvailable===true&&!account.previousDocuments)return 'connect';
  if(!meeting&&account.telegramAvailable===false&&telegramName(account.contacts?.telegram))return 'unlink';
  return null;
}
export function validBinding(data){
  return !!telegramName(data?.telegram)&&typeof data.proof==='string'&&/^[a-f0-9]{64}$/.test(data.proof)&&
    Number.isSafeInteger(data.expires)&&data.expires>Date.now();
}
// У старых карточек мог быть canContact для непроверенного имени.
export function canViewTelegram(user,item){
  return !!user?.id&&item.liked===true&&item.canContact===true&&item.author?.telegramVerified===true&&
    !item.mine&&!item.hidden;
}
export function organizerContacts({telegram}){
  if(!telegramName(telegram))return [];
  return [{kind:'telegram',title:'Telegram',label:'@'+telegram,value:'@'+telegram}];
}
export async function copyContact(value,until,env=globalThis){
  if(env.document.hidden||!(Date.now()<until))return 'closed';
  try{
    await env.navigator.clipboard.writeText(value);
    return 'copied';
  }catch{
    return 'manual';
  }
}

// Черновик формы содержит только результат проверки, пока открыта исходная сессия.
export function contactForm(saved={},draft={},meeting=false){
  const stored=telegramName(saved.telegram);
  const binding=draft.binding;
  const unlink=!meeting&&!!stored&&draft.unlink===true;
  const changed=meeting?draft.shareTelegram===true:unlink||!!binding;
  const consent=changed&&!unlink;
  const valid=!!binding&&validBinding(binding);
  const telegram=unlink?'':binding?(valid?binding.telegram:''):stored;
  const save=meeting&&!stored&&draft.saveTelegram===true;
  const approved=valid&&draft.approval?.proof===binding.proof&&typeof draft.approval.token==='string'&&
    /^[a-f0-9]{64}$/.test(draft.approval.token);
  const ready=!consent||!!telegram&&draft.confirmed===true&&(!save||approved);
  const payload=changed&&ready?{contactTelegram:telegram,contactRevision:saved.revision??null}:undefined;
  if(payload&&consent){
    payload.contactConsent='__CONTACTS_VERSION__';
    if(binding)payload.telegramProof=binding.proof;
    if(meeting)payload.saveTelegram=save;
    if(save)payload.telegramSaveApproval=draft.approval.token;
  }
  return {changed,consent,ready,telegram,needsEmail:save&&!approved,expired:!!binding&&!valid,payload};
}
