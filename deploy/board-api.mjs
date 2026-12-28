// Отдельная сборка. Адрес устанавливает сборщик, не строка запроса или localStorage.
import {openPilotSession} from './client.mjs';
import {watchRefresh} from './refresh.mjs';
import {thumbnail,coverSource,avatarPixels} from './thumbnail.mjs';
import {validate} from './validation.mjs';
import {origin,send as transport,invitation} from './connection.mjs';
let promotionMode='off';
async function send(request){
  try{
    const response=await transport(request);
    if(response.ok&&new URL(request.url).pathname==='/api/board'){
      const value=response.headers.get('X-Tusovka-Promotion');
      promotionMode=value==='free'||value==='test'?value:'off';
    }
    return response;
  }
  catch(error){
    if(error.name==='AbortError')throw error;
    throw Error('Нет ответа сервера. Проверьте связь и обновите ленту.');
  }
}
export const staticDemo=false;
async function cover(draft,signal){
  const item=coverSource(draft);
  if(!item.listed)return session().photo(item);
  return boardImage(item,signal,'photo');
}
async function boardImage(item,signal,kind){
  if(!/^[a-f0-9-]{36}$/.test(item.id)||!Number.isSafeInteger(item.version))throw Error('Неверное фото.');
  const response=await send(new Request(origin+'/api/board/'+item.id+'/'+kind+'?v='+item.version,{
    credentials:'omit',mode:'cors',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
    signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])
  }));
  if(!response.ok||response.headers.get('content-type')!=='image/bmp')throw Error('Фото недоступно.');
  return response.blob();
}
// Только анонимный доступ этого браузера. Приглашение модератора сюда не попадает.
const storageName='tusovka-visitor-v1';
const moderation=location.hash==='#moderation';
let member=null,opening,clearView=()=>{};
const storageError=()=>Error('Разрешите сайту сохранять данные браузера для управления своими встречами.');
function stored(){
  try{return localStorage.getItem(storageName);}catch{return null;}
}
function forget(token){
  if(stored()===token)localStorage.removeItem(storageName);
}
async function openVisitor(create){
  if(member)return member;
  if(moderation)throw Error('Для проверки жалоб войдите как модератор.');
  let token=stored();
  if(!token){
    if(!create)return null;
    if(!navigator.onLine)throw Error('Нет сети. Подключитесь и повторите.');
    const response=await send(new Request(origin+'/api/visitor',{
      method:'POST',headers:{'X-Tusovka-Visitor':'1'},credentials:'omit',mode:'cors',redirect:'error',
      cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(10000)
    }));
    const data=await response.json().catch(()=>null);
    if(response.status!==201||!/^([a-f0-9]{64})$/.test(data?.token||''))
      throw Error(data?.error||'Создание встреч временно недоступно.');
    token=data.token;
    try{localStorage.setItem(storageName,token);}catch{throw storageError();}
  }
  let current;
  try{
    current=await openPilotSession({origin,send,token,visitor:true,onClear(preserve){
      if(!current||member!==current)return;
      member=null;
      if(!preserve)forget(token);
      clearView();
    }});
  }catch(error){
    if(error.status!==401)throw error;
    forget(token);
    if(create)throw Error('Доступ истёк. Повторите действие для новой сессии.');
    return null;
  }
  if(stored()!==token){
    current.discard();
    throw storageError();
  }
  member=current;
  return current;
}
async function visitor(create=false){
  if(member)return member;
  if(moderation){
    if(create)throw Error('Откройте основную афишу для создания встречи.');
    return null;
  }
  if(!create&&!stored())return null;
  // Две вкладки с первой записью должны получить одного автора.
  if(!opening){
    const open=()=>openVisitor(create);
    opening=(navigator.locks?navigator.locks.request(storageName,open):open()).finally(()=>{opening=null;});
  }
  const active=await opening;
  if(create&&!active)throw Error('Сессия изменилась. Повторите действие.');
  return active;
}
function session(){
  if(!member)throw Error('Доступ завершён. Обновите страницу.');
  return member;
}
window.addEventListener('storage',event=>{
  if(moderation)return;
  if(event.key===null||(event.key===storageName&&event.oldValue!==null))member?.discard();
});
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
async function read(id,signal){
  const active=await visitor();
  if(active)return active.board(id,signal);
  if(id&&!/^[a-f0-9-]{36}$/.test(id))throw Error('Некорректная ссылка.');
  const response=await send(new Request(origin+'/api/board'+(id?'/'+id:''),{
    credentials:'omit',mode:'cors',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
    signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])
  }));
  const value=await response.json().catch(()=>null);
  if(!response.ok||!value)throw Object.assign(Error(value?.error||'Афиша временно недоступна.'),{
    status:response.status,retryAfter:response.headers.get('retry-after')
  });
  const rows=id?[value]:value;
  if(!Array.isArray(rows)||!rows.every(item=>item.listed===true&&item.mine===false))
    throw Error('Нет корректного ответа афиши.');
  return value;
}
function watch(id,options){
  return watchRefresh({...options,detail:!!id,signal:member?.signal,read:async signal=>{
    try{
      const data=await read(id,signal);
      if(id?data.id!==id||!data.listed||data.mine:!Array.isArray(data))throw Error('Ошибка ответа афиши.');
      return {items:data};
    }catch(error){
      if(!error.status)throw Error('Не удалось обновить афишу. Проверьте соединение.');
      throw error;
    }
  }});
}
export const api={
  board:true,thumbnail,cover,moderation,
  avatar:(item,signal)=>boardImage(item,signal,'avatar'),
  get promotionMode(){return promotionMode;},
  onClear(fn){clearView=fn;},
  get moderator(){return member?.moderator===true;},
  queue:()=>session().queue(),
  decide:(row,action)=>session().decide(row.id,row.version,action),
  get signedIn(){return !!member;},
  async login(token,onClear){
    if(!moderation||member)throw Error('Вход недоступен.');
    let active=false;
    member=await openPilotSession({origin,send,token:invitation(token),onClear(){
      if(active){member=null;onClear();}
    }});
    if(!member.moderator){member.discard();member=null;throw Error('Нет прав модератора.');}
    active=true;
  },
  logout:()=>session().logout(),
  watch:options=>watch(null,options),
  watchDetail:watch,
  async save(input,ticket){
    if(!ticket)throw Error('Для публикации подтвердите профиль.');
    const {image,appearance,author,...other}=input;
    const fields=validate(other);
    if(ticket)fields.ticket=ticket;
    if(author&&fields.listed){
      fields.author={name:author.name,emoji:author.emoji};
      if(author.photo)fields.author.pixels=await avatarPixels(author.photo);
    }
    if(appearance)fields.appearance=appearance;
    delete fields.theme;
    delete fields.image;
    if(image){
      const prefix='data:image/bmp;base64,';
      if(!image.startsWith(prefix))throw Error('Выберите фото заново.');
      // Передаём только пиксели, 54 байта заголовка занимают 72 символа.
      fields.pixels=image.slice(prefix.length+72);
    }
    return (await visitor(true)).save(fields);
  },
  promotion:(item,choice)=>session().promotion(item,choice),
  interest:async(item,liked)=>(await visitor(true)).interest(item,liked),
  report:async(item,reason)=>(await visitor(true)).report(item,reason)
};
