import {telegramErrors} from './contact-fields.mjs';
import {useEffect,useRef,useState} from '../vendor/ui.js';
import {pendingChallenge,supportedEmail} from './email-address.js';
import {photoStorageFeedback} from './identity.js';

export const enabled=document.documentElement.dataset.auth==='email'&&location.origin==='https://__REG_HOST__';
const messages={
  ...telegramErrors,
  paused:'Отправка кодов недоступна',
  slowDown:'Повтори через минуту',
  email:'Проверь адрес почты',
  emailDomain:'Используй почту Mail, Яндекса или Рамблера',
  school:'Выбери вуз или колледж',
  contactsChanged:'Контакты изменились. Проверь их ещё раз',
  verificationRequired:'Подтверди изменения кодом из письма',
  address:'Укажи почту этого профиля',
  consent:'Условия изменились',
  emoji:'Выбери один эмодзи',
  image:'Фото не сохранилось',
  name:'Укажи имя до 40 символов',
  code:'Код не подошёл',
  limit:'Лимит писем исчерпан',
  wait:'Запроси код чуть позже',
  expired:'Код истёк. Запроси новый',
  delivery:'Не удалось отправить код',
  changed:'Профиль изменился'
};
async function request(route,data={}){
  if(!enabled)throw Error('Вход недоступен.');
  try{
    const response=await fetch('/auth-api/'+route,{method:'POST',credentials:'same-origin',redirect:'error',
      headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(12000)});
    const body=await response.json();
    if(!response.ok)throw Object.assign(Error(response.status===401?'Войди заново':messages[body.error]||'Нет связи с сервисом входа'),
      {status:response.status,reason:body.error,retryAfter:body.retryAfter});
    return body;
  }catch(error){
    if(error.status)throw error;
    throw Error('Нет связи с сервисом входа');
  }
}
const photoKey=id=>'tusovki.live.photo.'+id;
function withPhoto(user){
  if(!user)return null;
  if(user.syncedPhoto)return user;
  try{
    const raw=localStorage.getItem(photoKey(user.id));
    // Прежнее локальное фото доступно только владельцу. Локальный флаг видимости устарел.
    const saved=raw?.startsWith('data:')?{photo:raw}:JSON.parse(raw||'null');
    if(!saved||(saved.revision??0)!==(user.photoRevision??0))return user;
    return {...user,photo:saved.photo,publicPhoto:false};
  }catch{return user;}
}

export function useEmail(){
  const [state,setState]=useState({checking:enabled});
  const generation=useRef(0);
  const channel=useRef(),sent=useRef();
  async function refresh(background=false){
    const version=++generation.current;
    try{
      const data=await request('session');
      if(version===generation.current){
        const user=withPhoto(data.user);
        setState(previous=>({...data,user,ownerEmail:data.ownerEmail||
          (previous.user?.id===user?.id&&previous.expires===data.expires?previous.ownerEmail:undefined)}));
      }
    }catch(error){
      if(version===generation.current&&background!==true)setState({error:error.message});
    }
  }
  useEffect(()=>{
    if(!enabled)return;
    refresh();
    const sync=()=>{if(!document.hidden)refresh();};
    if(typeof BroadcastChannel==='function'){
      channel.current=new BroadcastChannel('tusovka.live.email');
      channel.current.onmessage=refresh;
    }
    const restored=event=>{if(event.persisted)sync();};
    window.addEventListener('pageshow',restored);
    document.addEventListener('visibilitychange',sync);
    return ()=>{
      window.removeEventListener('pageshow',restored);
      document.removeEventListener('visibilitychange',sync);
      channel.current?.close();
    };
  },[]);
  useEffect(()=>{
    if(!state.expires)return;
    const check=setInterval(()=>{if(!document.hidden&&navigator.onLine)refresh(true);},60000);
    const timer=setTimeout(()=>setState({}),Math.max(0,state.expires-Date.now()));
    return ()=>{clearTimeout(timer);clearInterval(check);};
  },[state.expires]);
  // Старый сеанс мог начаться до появления защищённой cookie. Проверяем
  // уже привязанный адрес, не меняя профиль и не запрашивая письмо.
  async function rememberEmail(profileId,email){
    const version=++generation.current;
    let data;
    try{data=await request('session',{profileId,rememberEmail:email});}
    catch(error){
      if(error.status===401||['changed','contactsChanged'].includes(error.reason))await refresh();
      throw error;
    }
    if(data.user?.id!==profileId||data.ownerEmail!==email||version!==generation.current){
      await refresh();
      throw Object.assign(Error(messages.changed),{reason:'changed'});
    }
    setState(previous=>previous.user?.id===profileId?{...previous,ownerEmail:data.ownerEmail}:previous);
    channel.current?.postMessage('refresh');
  }
  async function change(route,data,photo,verifiedAddress){
    let next;
    try{next=await request(route,data);}
    catch(error){
      if(error.status===401||['changed','contactsChanged'].includes(error.reason))await refresh();
      if(route==='verify'&&error.status===410)sent.current=null;
      throw error;
    }
    ++generation.current;
    const editing=route==='verify'&&!!data.editProfileId;
    if(route==='verify'||route==='logout'||next.created)sent.current=null;
    if(editing&&next.user?.id!==data.editProfileId){
      await refresh();
      throw Object.assign(Error(messages.changed),{reason:'changed'});
    }
    if((route==='verify'&&(!editing||!state.ownerEmail))||(route==='profile'&&next.created)){
      const attach=editing&&verifiedAddress;
      let check;
      try{
        check=await request('session',attach?{profileId:next.user.id,rememberEmail:verifiedAddress}:{});
      }catch(error){
        // Проверка адреса не должна блокировать уже подтверждённый вход.
        if(!attach||![400,401,409,429].includes(error.status))throw error;
        check=await request('session');
      }
      if(!check.expires||check.user?.id!==next.user?.id||(!next.user&&(!check.pendingId||check.pendingId!==next.pendingId))){
        await refresh();
        throw Object.assign(Error('Для входа нужны cookie'),{reason:'cookie'});
      }
      next.ownerEmail=check.ownerEmail;
      next.contactsEnabled=check.contactsEnabled;
      next.previousPolicy=check.previousPolicy;
      next.telegramAvailable=check.telegramAvailable;
      next.contacts=check.contacts;
    }
    let feedback={warning:'',reviewPhoto:false};
    if(next.user&&photo!==undefined&&(editing||route==='profile'||next.created)){
      try{
        if(photo&&!next.user.syncedPhoto)localStorage.setItem(photoKey(next.user.id),
          JSON.stringify({photo,revision:next.user.photoRevision??0}));
        else localStorage.removeItem(photoKey(next.user.id));
      }catch{
        feedback=photoStorageFeedback({user:next.user,photo,route,created:next.created,ownerId:data.id});
      }
    }
    const user=withPhoto(next.user);
    // В базе хранится только контрольное значение почты. Адрес показываем самому
    // владельцу в рамках этого входа и никогда не передаём в открытую карточку.
    setState(previous=>({...next,user,
      contactsEnabled:next.contactsEnabled??previous.contactsEnabled,
      signedInHere:(route==='verify'&&!editing)||next.created===true,
      ownerEmail:next.ownerEmail||(route==='verify'&&user?verifiedAddress:
        route==='profile'&&user&&previous.user?.id===user.id?previous.ownerEmail:undefined)}));
    channel.current?.postMessage('refresh');
    return {...feedback,user,created:!!next.created,pending:!!next.expires&&!next.user};
  }
  async function start(data){
    if(!supportedEmail(data.email)){
      const text=data.editProfileId&&state.ownerEmail?'На эту почту больше нельзя отправить код':messages.emailDomain;
      throw Object.assign(Error(text),{reason:'emailDomain'});
    }
    // При отмене и повторе в течение паузы можно ввести уже отправленный код.
    const recent=pendingChallenge(sent.current,data);
    if(recent)return recent;
    sent.current=null;
    let next;
    try{next=await request('start',data);}
    catch(error){
      if(data.editProfileId&&[401,409].includes(error.status))await refresh();
      throw error;
    }
    sent.current={email:data.email,editProfileId:data.editProfileId,id:next.id,until:Date.now()+next.retryAfter*1000};
    return next;
  }
  async function approveTelegramSave({id,code,editProfileId,telegramProof}){
    try{
      const data=await request('verify',{id,code,editProfileId,telegramProof,approveTelegramSave:true,
        contactConsent:'__CONTACTS_VERSION__'});
      if(sent.current?.id===id)sent.current=null;
      return data.telegramSaveApproval;
    }catch(error){
      if(error.status===410&&sent.current?.id===id)sent.current=null;
      if(error.status===401||error.reason==='changed')await refresh();
      throw error;
    }
  }
  function removed(id){
    ++generation.current;
    sent.current=null;
    try{localStorage.removeItem(photoKey(id));}catch{}
    setState({});
    channel.current?.postMessage('refresh');
  }
  function refreshContacts(){
    channel.current?.postMessage('refresh');
    return refresh(true);
  }
  return {...state,refresh,refreshContacts,rememberEmail,change,start,approveTelegramSave,removed};
}
