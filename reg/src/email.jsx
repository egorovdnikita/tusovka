import {providerError} from './email-address.js';
import {useEffect,useRef,useState} from '../vendor/ui.js';

export const enabled=document.documentElement.dataset.auth==='email'&&location.origin==='https://__REG_HOST__';
const messages={
  emailDomain:providerError,
  paused:'Отправка кодов временно недоступна.',
  slowDown:'Слишком частые запросы. Подожди минуту и попробуй ещё раз.',
  email:'Проверьте адрес почты.',
  consent:'Условия обновились. Обновите страницу и подтвердите новую редакцию документов.',
  emoji:'Выбери один эмодзи.',
  image:'Не удалось сохранить фото. Выбери изображение заново.',
  name:'Укажите имя длиной до 40 символов.',
  code:'Код не подошёл. Попробуйте ещё раз.',
  limit:'Лимит отправок исчерпан. Попробуйте позже.',
  wait:'Новый код можно запросить чуть позже.',
  expired:'Код истёк или уже использован. Запросите новый.',
  delivery:'Не удалось отправить код. Проверьте адрес почты и попробуйте позже.',
  changed:'Профиль изменился. Обновите страницу.'
};
async function request(route,data={}){
  if(!enabled)throw Error('Вход недоступен.');
  try{
    const response=await fetch('/auth-api/'+route,{method:'POST',credentials:'same-origin',redirect:'error',
      headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(12000)});
    const body=await response.json();
    if(!response.ok)throw Object.assign(Error(response.status===401?'Войдите заново.':messages[body.error]||'Сервис входа недоступен.'),
      {status:response.status,retryAfter:body.retryAfter});
    return body;
  }catch(error){
    if(error.status)throw error;
    throw Error('Нет связи с сервисом входа. Попробуйте ещё раз.');
  }
}
const photoKey=id=>'tusovki.live.photo.'+id;
function withPhoto(user){
  if(!user)return null;
  try{
    const raw=localStorage.getItem(photoKey(user.id));
    // Разрешение на публикацию действует только для этой фотографии на этом устройстве.
    const saved=raw?.startsWith('data:')?{photo:raw}:JSON.parse(raw||'null');
    if(!saved||(saved.revision??0)!==(user.photoRevision??0))return user;
    return {...user,photo:user.syncedPhoto?user.photo:saved.photo,publicPhoto:saved.publicPhoto===true};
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
      if(version===generation.current)setState({...data,user:withPhoto(data.user)});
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
  async function change(route,data,photo,publicPhoto=false){
    let next;
    try{next=await request(route,data);}
    catch(error){
      if(error.status===401)await refresh();
      if(route==='verify'&&error.status===410)sent.current=null;
      throw error;
    }
    ++generation.current;
    if(route==='verify'||(route==='profile'&&next.created)){
      sent.current=null;
      const check=await request('session');
      if(!check.expires||check.user?.id!==next.user?.id)throw Error('Не удалось сохранить вход. Разрешите cookie и войдите снова.');
    }
    let warning='';
    if(next.user&&photo!==undefined&&(route==='profile'||next.created)){
      try{
        if(photo&&(!next.user.syncedPhoto||publicPhoto))localStorage.setItem(photoKey(next.user.id),
          JSON.stringify({photo:next.user.syncedPhoto?'':photo,publicPhoto,revision:next.user.photoRevision??0}));
        else localStorage.removeItem(photoKey(next.user.id));
      }catch{warning='Не удалось сохранить настройки фото на устройстве.';}
    }
    const user=withPhoto(next.user);
    setState({...next,user,signedInHere:route==='verify'||next.created===true});
    channel.current?.postMessage('refresh');
    return {warning,user,pending:!!next.expires&&!next.user};
  }
  async function start(data){
    // При отмене и повторе в течение паузы можно ввести уже отправленный код.
    const recent=sent.current;
    if(recent?.email===data.email&&recent.until>Date.now())
      return {id:recent.id,retryAfter:Math.ceil((recent.until-Date.now())/1000)};
    sent.current=null;
    const next=await request('start',data);
    sent.current={email:data.email,id:next.id,until:Date.now()+next.retryAfter*1000};
    return next;
  }
  function removed(id){
    ++generation.current;
    sent.current=null;
    try{localStorage.removeItem(photoKey(id));}catch{}
    setState({});
    channel.current?.postMessage('refresh');
  }
  return {...state,refresh,change,start,removed};
}
