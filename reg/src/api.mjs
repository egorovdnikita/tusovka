import {providerError} from './email-address.js';
import {watchRefresh} from './refresh.mjs';
import {thumbnail,avatarPixels,decodePixels} from './thumbnail.mjs';
import {detectTheme} from './meetings.mjs';
export const staticDemo=false;
const messages={
  emailDomain:providerError,
  profile:'Войди в профиль, чтобы продолжить.',
  slowDown:'Слишком частые запросы. Подожди минуту и попробуй ещё раз.',
  account:'Профиль изменился. Обнови страницу и проверь, кто вошёл.',
  fields:'Проверь данные встречи.',date:'Выбери будущее время по Якутску в ближайшие 90 дней.',
  limit:'Слишком много публикаций. Попробуй позже.',image:'Выбери фото заново.',
  missing:'Встреча недоступна.',forbidden:'Нет доступа к модерации.',
  stale:'Жалоба уже рассмотрена или встреча изменилась. Обнови список.',
  reportLimit:'Слишком много жалоб за час. Попробуй позже или напиши оператору.',
  email:'Проверь адрес почты.',address:'Укажи почту этого профиля.',
  code:'Код не подошёл. Проверь его и введи ещё раз.',
  expired:'Код истёк или попытки закончились. Запроси новый код.',
  wait:'Подожди минуту после прошлого запроса.',
  delivery:'Не удалось отправить письмо. Попробуй позже.',paused:'Отправка временно недоступна.'
};
async function call(op,data={},signal){
  const r=await fetch('/board.php',{method:'POST',credentials:'same-origin',cache:'no-store',
    redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({op,...data}),
    signal:signal?AbortSignal.any([signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000)});
  const result=await r.json();
  if(!r.ok)throw Object.assign(Error(op==='requestRemoval'&&result.error==='limit'?'Лимит писем исчерпан. Попробуй позже.':messages[result.error]||'Не удалось выполнить действие. Попробуй позже.'),{status:r.status});
  return result;
}
const enrich=item=>({...item,theme:detectTheme(item.title,'')});
function watch(id,options){
  return watchRefresh({...options,detail:!!id,read:async signal=>({
    items:id?enrich(await call('get',{id},signal)):(await call('list',{},signal)).map(enrich)
  })});
}
async function picture(kind,size,item,signal){
  const {pixels}=await call(kind,{id:item.id},signal);
  return new Blob([decodePixels(pixels,size)],{type:'image/bmp'});
}
export const api={
  board:true,thumbnail,moderation:false,
  reports:(profileId,mine,history,cursor,signal)=>mine?
    call('myReports',{profileId,cursor},signal):call('queue',{profileId,history,cursor},signal),
  decide:(profileId,row,decision)=>call('decide',{profileId,reportId:row.id,meeting:row.meeting,created:row.created,decision}),
  stop:(profileId,id)=>id?call('stop',{profileId,id}):call('stopAll',{profileId}),
  logoutOthers:profileId=>call('logoutOthers',{profileId}),
  copy:profileId=>call('export',{profileId}),
  requestRemoval:(profileId,email)=>call('requestRemoval',{profileId,email}),
  removeProfile:(profileId,id,code)=>call('removeProfile',{profileId,id,code}),
  watch:options=>watch(null,options),watchDetail:watch,
  cover:(item,signal)=>picture('cover',256,item,signal),
  avatar:(item,signal)=>picture('avatar',96,item,signal),
  async save(input,identity){
    const {title,place,date,time,community,listed,image,author}=input;
    if(!identity?.profileId||!identity?.draftId)throw Error(messages.profile);
    const data={title,place,date,time,community,listed,...identity};
    if(image){
      if(!image.startsWith('data:image/bmp;base64,'))throw Error(messages.image);
      data.pixels=image.slice('data:image/bmp;base64,'.length+72);
    }
    if(author?.photo)data.avatar=await avatarPixels(author.photo);
    return enrich(await call('save',data));
  },
  interest:async({id},liked,profileId)=>enrich(await call('interest',{id,liked,profileId})),
  report:({id},reason,profileId)=>call('report',{id,reason,profileId})
};
