import {useEffect,useRef,useState} from '../vendor/ui.js';

const mode=document.documentElement.dataset.phone;
export const trial=import.meta.localPreview&&mode==='check'&&location.hostname==='127.0.0.1';
export const enabled=trial||mode==='enabled'&&location.protocol==='https:';
const messages={
  phone:'Проверьте номер и согласие на отправку.',
  name:'Укажите имя длиной до 40 символов.',
  code:'Код не подошёл. Попробуйте ещё раз.',
  limit:'Лимит отправок исчерпан. Попробуйте позже.',
  wait:'Новый код можно запросить чуть позже.',
  expired:'Код истёк или уже использован. Запросите новый.',
  delivery:'Не удалось отправить код. Проверьте номер и попробуйте позже.',
  changed:'Профиль изменился. Обновите страницу.'
};
async function request(route,data={}){
  if(!enabled)throw Error('Вход по СМС пока не подключён.');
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
const photoKey=id=>'tusovki.account.photo.'+id;
function withPhoto(user){
  if(!user)return null;
  try{
    const raw=localStorage.getItem(photoKey(user.id));
    // Старые фото были обещаны только этому браузеру.
    if(!raw||raw.startsWith('data:'))return {...user,photo:raw||''};
    const saved=JSON.parse(raw);
    return {...user,photo:saved.photo,publicPhoto:saved.publicPhoto===true};
  }catch{return user;}
}

export function usePhone(){
  const [state,setState]=useState({checking:enabled});
  const generation=useRef(0);
  const channel=useRef(),sent=useRef();
  async function refresh(){
    const version=++generation.current;
    try{
      const data=await request('session');
      if(version===generation.current)setState({...data,user:withPhoto(data.user)});
    }catch(error){
      if(version===generation.current)setState({error:error.message});
    }
  }
  useEffect(()=>{
    if(!enabled)return;
    refresh();
    const sync=()=>{if(!document.hidden)refresh();};
    if(typeof BroadcastChannel==='function'){
      channel.current=new BroadcastChannel('tusovka.phone');
      channel.current.onmessage=refresh;
    }
    document.addEventListener('visibilitychange',sync);
    return ()=>{
      document.removeEventListener('visibilitychange',sync);
      channel.current?.close();
    };
  },[]);
  useEffect(()=>{
    if(!state.expires)return;
    const timer=setTimeout(()=>setState({}),Math.max(0,state.expires-Date.now()));
    return ()=>clearTimeout(timer);
  },[state.expires]);
  async function change(route,data,photo,publicPhoto=false){
    let next;
    try{next=await request(route,data);}
    catch(error){if(error.status===401)await refresh();throw error;}
    ++generation.current;
    if(route==='verify'){
      sent.current=null;
      const check=await request('session');
      if(!check.expires||check.user?.id!==next.user?.id)throw Error('Не удалось сохранить вход. Разрешите cookie и войдите снова.');
    }
    let warning='';
    if(next.user&&photo!==undefined&&(route==='profile'||next.created)){
      try{
        if(photo)localStorage.setItem(photoKey(next.user.id),JSON.stringify({photo,publicPhoto}));
        else localStorage.removeItem(photoKey(next.user.id));
      }catch{warning='Фото не сохранилось на устройстве.';}
    }
    const user=withPhoto(next.user);
    setState({...next,user});
    channel.current?.postMessage('refresh');
    return {warning,user,pending:!!next.expires&&!next.user};
  }
  async function permit(user,draft){
    try{
      const {ticket}=await request('publication',{id:user.id,draft});
      if(!ticket)throw Error('Подтвердите профиль ещё раз.');
      return ticket;
    }catch(error){
      if(error.status===403)await refresh();
      throw error;
    }
  }
  async function start(data){
    // При отмене и повторе в течение паузы можно ввести уже отправленный код.
    const recent=sent.current;
    if(recent?.phone===data.phone&&recent.until>Date.now())
      return {id:recent.id,retryAfter:Math.ceil((recent.until-Date.now())/1000)};
    const next=await request('start',data);
    sent.current={phone:data.phone,id:next.id,until:Date.now()+next.retryAfter*1000};
    return next;
  }
  return {...state,refresh,change,permit,start};
}
