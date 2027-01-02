import {creationWarning} from './meeting-form.mjs';
import {telegramErrors} from './contact-fields.mjs';
import {watchRefresh} from './refresh.mjs';
import {detectTheme} from './meetings.mjs';
import {normalizePoint,normalizeDirections} from './point.mjs';
export const staticDemo=false;
const messages={
  ...telegramErrors,
  landmark:'Оставь только ориентир без контактов и номеров помещений',
  contact:creationWarning('contact').message,details:creationWarning('details').message,
  adultRequired:'Проверь возрастное ограничение в профиле.',
  profile:'Войди в профиль, чтобы продолжить.',
  slowDown:'Слишком частые запросы. Подожди минуту и попробуй ещё раз.',
  account:'Профиль изменился. Обнови страницу и проверь, кто вошёл.',
  school:'Проверь вуз или колледж в профиле и повтори публикацию.',
  changed:'Профиль изменился. Проверь подпись перед публикацией.',
  fields:'Проверь данные встречи.',date:'Выбери будущее время по Якутску в ближайшие 90 дней.',
  limit:'Слишком много публикаций. Попробуй позже.',
  missing:'Встреча недоступна.',forbidden:'Нет доступа к модерации.',
  safetyPause:'Выдача временно приостановлена для защиты данных.',
  caseChanged:'Запись уже изменилась. Закрой окно и обнови список.',
  caseFields:'Проверь даты, основание и выбранное действие.',
  stale:'Жалоба уже рассмотрена или встреча изменилась. Обнови список.',
  reportLimit:'Достигнут лимит жалоб за час',
  contactsChanged:'Контакты изменились. Проверь их ещё раз.',
  contactLimit:'Сегодня ты уже открыл контакты двух организаторов. Следующий доступ — с полуночи по Якутску.',
  feedbackSaved:'Ответ уже сохранён.',
  pushPaused:'Уведомления на устройстве пока недоступны.',
  consent:'Условия изменились. Обнови страницу.',
  activeLimit:'Сначала откажись от одной из встреч.',
  distinctLimit:'Сегодня ты уже записывался на четыре разные встречи. Новую можно выбрать после полуночи по Якутску.',
  dayLimit:'Сегодня лимит встреч исчерпан. Новые места появятся в полночь по Якутску.',
  staleInterest:'Список встреч изменился. Нажми «Я бы пошёл» ещё раз.'
};
async function call(op,data={},signal){
  let r,result;
  try{
    r=await fetch('/board.php',{method:'POST',credentials:'same-origin',cache:'no-store',keepalive:op==='telegramCancel',
      redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({op,...data}),
      signal:signal?AbortSignal.any([signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000)});
    result=await r.json();
  }catch(error){
    if(signal?.aborted)throw error;
    throw Error(navigator.onLine?'Нет ответа от сервера. Попробуй ещё раз.':'Нет подключения к интернету.');
  }
  if(!r.ok)throw Object.assign(Error(op==='contacts'&&[403,404].includes(r.status)?
    'Контакт больше недоступен.':op==='directions'&&result?.error==='forbidden'?
    'Подробности доступны участникам встречи.':messages[result?.error]||'Не удалось выполнить действие. Попробуй позже.'),
    {status:r.status,code:result?.error,retryAfter:r.headers.get('Retry-After'),
      choices:result?.error==='activeLimit'?result.choices:undefined});
  return result;
}
// Старая подпись и метка из профиля сами по себе не разрешают открытый показ.
const avatarGrant=portraitStamp=>({portraitStamp,publicAvatarConsent:'avatar-v1'});
const enrich=item=>({...item,theme:item.theme??detectTheme(item.title,'')});
function watch(id,options){
  return watchRefresh({...options,detail:!!id,read:async signal=>({
    items:id?enrich(await call('get',{id},signal)):(await call('list',{},signal)).map(enrich)
  })});
}
export const api={
  board:true,moderation:false,
  confirmAge:(profileId,data)=>call('confirmAge',{profileId,...data}),
  incidents:(profileId,archive,offset,signalOffset,signal)=>call('incidents',{profileId,archive,offset,signalOffset},signal),
  incidentAction:(profileId,fields)=>call('incidentAction',{...fields,profileId}),
  caseList:(profileId,view,offset,signal)=>call('caseList',{profileId,view,offset},signal),
  caseHistory:(profileId,fields,signal)=>call('caseHistory',{...fields,profileId},signal),
  caseAction:(profileId,fields)=>call('caseAction',{...fields,profileId}),
  removeOwnPortrait:(profileId,stamp)=>call('removeOwnPortrait',{profileId,stamp}),
  portraits:(profileId,cursor,signal)=>call('portraits',{profileId,cursor},signal),
  removePortrait:(profileId,stamp)=>call('removePortrait',{profileId,stamp}),
  reports:(profileId,history,cursor,signal)=>call('queue',{profileId,history,cursor},signal),
  decide:(profileId,row,decision,basis)=>call('decide',{profileId,basis,reportId:row.id,meeting:row.meeting,created:row.created,decision}),
  stop:(profileId,id)=>call('stop',{profileId,id}),
  setPublicAvatar:(profileId,id,stamp)=>call('setPublicAvatar',{profileId,id,...avatarGrant(stamp)}),
  hideSignature:(profileId,id)=>call('hideSignature',{profileId,id}),
  restoreHidden:(profileId,id)=>call('restoreHidden',{profileId,id}),
  showContacts:(id,profileId,visibilityVersion,telegram,revision,proof)=>call('showContacts',{
    id,profileId,visibilityVersion,contactTelegram:telegram,contactRevision:revision??null,
    contactConsent:'__CONTACTS_VERSION__',telegramProof:proof
  }),
  unblockContacts:(id,profileId,member)=>call('unblockContacts',{id,profileId,member}),
  revokeContacts:(id,profileId)=>call('revokeContacts',{id,profileId}),
  blockContacts:(id,profileId,member)=>call('blockContacts',{id,profileId,member}),
  pendingFeedback:(profileId,signal)=>call('pendingFeedback',{profileId},signal),
  feedback:(id,profileId,outcome,again)=>call('feedback',{id,profileId,outcome,again}),
  rendezvous:(id,profileId,signal)=>call('rendezvous',{id,profileId},signal),
  arrival:(id,profileId,here)=>call('arrival',{id,profileId,here}),
  telegramStart:(profileId,signal)=>call('telegramStart',{profileId,contactConsent:'__CONTACTS_VERSION__'},signal),
  telegramDelivery:(profileId,challenge,signal)=>call('telegramDelivery',{profileId,challenge},signal),
  telegramCancel:(profileId,challenge)=>call('telegramCancel',{profileId,challenge}),
  telegramCheck:(profileId,challenge,code,signal)=>call('telegramCheck',{profileId,challenge,code},signal),
  contacts:(id,profileId,signal)=>call('contacts',{id,profileId},signal),
  directions:(id,profileId,signal)=>call('directions',{id,profileId},signal),
  participants:(id,cursor,signal)=>call('participants',{id,cursor},signal),
  publicProfile:(publicId,signal)=>call('publicProfile',{publicId},signal),
  watch:options=>watch(null,options),watchDetail:watch,
  async save(input,identity){
    const {title,place,date,time,community,district,theme,listed,author}=input;
    if(!identity?.profileId||!identity?.draftId)throw Error(messages.profile);
    const directions=normalizeDirections(input);
    if(!directions)throw Error(messages.fields);
    const {profileId,draftId}=identity;
    const data={title,place,date,time,community,district,theme,listed,profileId,draftId,...directions};
    if(identity.contacts?.contactTelegram){
      for(const key of ['contactTelegram','contactRevision','telegramProof','saveTelegram','telegramSaveApproval'])
        if(Object.hasOwn(identity.contacts,key))data[key]=identity.contacts[key];
      data.contactConsent='__CONTACTS_VERSION__';
    }
    if(input.point!=null){
      const point=normalizePoint(input.point);
      if(!point)throw Error(messages.fields);
      data.point=point;
    }
    if(input.publicSignature===true&&author){
      data.publicSignature=true;
      if(input.approvedAvatar){
        if(input.approvedAvatar!==author.portraitStamp)throw Object.assign(Error(messages.changed),{code:'changed'});
        Object.assign(data,avatarGrant(input.approvedAvatar));
      }
      data.signature={name:author.name,emoji:author.emoji,avatarColor:author.avatarColor||'',statusEmoji:author.statusEmoji||''};
    }
    return enrich(await call('save',data));
  },
  interest:async({id},liked,profileId,replaceId)=>{
    const {previous,...item}=await call('interest',{id,liked,profileId,participate:liked,replaceId});
    return {...enrich(item),...(previous?{previous:enrich(previous)}:{})};
  },
  report:({id},reason,profileId)=>call('report',{id,reason,profileId})
};
