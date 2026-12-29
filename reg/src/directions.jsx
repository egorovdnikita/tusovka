import {createElement,Fragment,useLayoutEffect,useRef,useState} from '../vendor/ui.js';
import {api} from './api.mjs';

const fields=[['entrance','Подъезд'],['floor','Этаж'],['room','Квартира, комната или кабинет']];

export function MeetingDirections({item,user,joined}){
  if(!item.id||!user?.id||item.hidden||item.hasDirections!==true||!(item.mine===true||joined===true))return null;
  // Даже до запуска эффекта другая встреча или другой профиль не увидят старые данные.
  return <Directions key={[item.id,user.id,item.mine,joined].join(':')} id={item.id} profileId={user.id}/>;
}

function Directions({id,profileId}){
  const [details,setDetails]=useState(null);
  const list=useRef();
  useLayoutEffect(()=>{
    let request,version=0,away=false;
    function hide(event){
      if(event?.type==='pagehide')away=true;
      request?.abort();
      request=null;
      // Браузер может заморозить страницу до следующего рендера React.
      if(list.current)list.current.hidden=true;
      setDetails(null);
    }
    async function read(event){
      if(event?.type==='pageshow')away=false;
      if(document.hidden||away)return hide();
      if(event?.persisted)hide();
      if(request)return;
      request=new AbortController();
      const {signal}=request;
      try{
        const data=await api.directions(id,profileId,signal);
        if(signal.aborted||document.hidden)return;
        const rows=fields.map(([key,label])=>[label,data[key]?.trim()]).filter(([,value])=>value);
        if(rows.length)setDetails({version:++version,rows,signal});
      }catch{
        // До подтверждения доступа закрытые поля не показываем.
      }
    }
    document.addEventListener('visibilitychange',read);
    window.addEventListener('pagehide',hide);
    window.addEventListener('pageshow',read);
    read();
    return ()=>{
      request?.abort();
      document.removeEventListener('visibilitychange',read);
      window.removeEventListener('pagehide',hide);
      window.removeEventListener('pageshow',read);
    };
  },[id,profileId]);
  if(!details||details.signal.aborted)return null;
  return <dl key={details.version} ref={list} className="meeting-directions">
    {details.rows.map(([label,value])=><Fragment key={label}><dt>{label}</dt><dd>{value}</dd></Fragment>)}
  </dl>;
}
