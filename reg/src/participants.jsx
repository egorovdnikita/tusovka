import {createElement,useEffect,useRef,useState} from '../vendor/ui.js';
import {Avatar,Author} from './person.jsx';
import {Meeting} from './cards.jsx';
import {Button,ActionBar,EmptyState,InlineAlert} from './product.jsx';
import {api} from './api.mjs';
import {Loader} from './ui.jsx';
import {mergeMembers} from './event-model.mjs';
import {ended} from './experience.mjs';
import {ContactConfirmation} from './contact-controls.jsx';

function ParticipantRow({person,children}){
  return <li className="participant-row" data-self={person.mine||undefined}>
    <Avatar person={person}/><Author person={person}/>
    {children}
  </li>;
}

export function ParticipantList({item,user,reload}){
  const [view,setView]=useState();
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const controller=useRef(),current=useRef();
  const [target,select]=useState(null),[revoked,setRevoked]=useState('');
  const ownerKey=[item.id,user?.id].join(':');
  const manage=!!(user?.id&&item.mine&&item.canRevokeContacts&&!item.hidden&&revoked!==ownerKey);
  const key=[ownerKey,item.interest,item.liked,manage].join(':');
  const page=view?.key===key?view:null;
  const selected=target?.member&&page?.members.find(p=>p.blockId===target.member&&!p.blocked);
  function done(member){
    select(null);
    if(!member)setRevoked(ownerKey);
    else{
      // Запрос следующей страницы мог начаться до блокировки.
      controller.current?.abort();
      controller.current=null;
      setBusy(false);
      setView(old=>old?.key===key?{...old,members:old.members.map(p=>
        p.blockId===member?{...p,blocked:true}:p)}:old);
    }
    reload?.();
  }
  const refresh=useRef();
  refresh.current=async more=>{
    if(controller.current)return;
    const task=new AbortController();
    controller.current=task;
    setError('');
    setBusy(true);
    try{
      const cursor=more?page?.next:null;
      const data=await api.participants(item.id,cursor??undefined,task.signal);
      if(task.signal.aborted)return;
      if(data.interest!==item.interest||data.liked!==item.liked)reload?.();
      // Если счётчики изменились между страницами, старые строки могут быть отозваны.
      if(cursor!=null&&(data.interest!==page.interest||data.anonymous!==page.anonymous)){
        setView(null);
        controller.current=null;
        return refresh.current(false);
      }
      const updated={key,next:data.next,interest:data.interest,anonymous:data.anonymous,
        members:mergeMembers(cursor==null?[]:page.members,data.participants)};
      current.current=updated;
      setView(updated);
    }catch(e){
      if(task.signal.aborted)return;
      if(!more)setView(null);
      if(e.status===404)reload?.();
      setError('Не удалось загрузить участников');
    }finally{
      if(controller.current===task){
        controller.current=null;
        setBusy(false);
      }
    }
  };
  useEffect(()=>{
    current.current=null;
    select(null);
    const sync=()=>{
      if(document.hidden)return;
      // Глубоко пролистанный список не сбрасываем на таймере. Смена счётчика
      // инициирует полное обновление независимо от видимой страницы.
      if((current.current?.members.length||0)<=30)refresh.current(false);
    };
    sync();
    const timer=setInterval(sync,30000);
    document.addEventListener('visibilitychange',sync);
    return ()=>{
      controller.current?.abort();
      controller.current=null;
      clearInterval(timer);
      document.removeEventListener('visibilitychange',sync);
    };
  },[key]);
  return <section className="participant-list" aria-labelledby="member-title" aria-busy={busy}>
    {manage?<div className="contact-controls">
      <h3 id="member-title">Участники</h3>
      <Button family="neutral" size="xs" aria-haspopup="dialog" onClick={()=>select({key})}>Скрыть контакты</Button>
    </div>:<h3 id="member-title">Участники</h3>}
    {page?.members.length>0&&<ul>{page.members.map(person=>
      <ParticipantRow key={person.publicId} person={person}>
        {manage&&person.blockId&&!person.blocked&&<Button family="neutral" size="xs" className="contact-block"
          aria-haspopup="dialog" aria-label={'Заблокировать доступ к контактам · '+person.name}
          onClick={()=>select({key,member:person.blockId})}>Заблокировать</Button>}
      </ParticipantRow>)}</ul>}
    {!page&&!error&&<span className="spinner" role="status" aria-label="Загружаем участников"/>}
    {page?.interest===0&&<p>Пока никого</p>}
    {page?.anonymous>0&&<p>Без публичного профиля · {page.anonymous}</p>}
    {error&&<InlineAlert>{error}</InlineAlert>}
    {(error||page?.next!=null)&&<Button family="neutral" fullWidth loading={busy} disabled={busy}
      onClick={()=>refresh.current(page?.next!=null)}>{error?'Повторить':'Показать ещё'}</Button>}
    {manage&&target?.key===key&&(!target.member||selected)&&
      <ContactConfirmation key={target.member||'revoke'} id={item.id} profileId={user.id}
        person={selected} close={()=>select(null)} done={done}/>}
  </section>;
}

// Только доступные на сервере публичные поля и активные карточки.
// Переход к автору доступен из шапки его встречи.
export function PublicProfile({profileKey,items=[],go,now,user}){
  const [state,setState]=useState({});
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    if(!/^[a-f0-9]{32}$/.test(profileKey)){setState({error:true,missing:true});return;}
    const controller=new AbortController();
    const {signal}=controller;
    setState({});
    let fetching=false;
    async function load(){
      if(fetching||document.hidden)return;
      fetching=true;
      try{
        const person=await api.publicProfile(profileKey,signal);
        if(!signal.aborted)setState({person});
      }catch(e){
        if(!signal.aborted)setState({error:true,missing:e.status===404});
      }finally{fetching=false;}
    }
    load();
    document.addEventListener('visibilitychange',load);
    const timer=setInterval(load,45000);
    return ()=>{
      document.removeEventListener('visibilitychange',load);
      clearInterval(timer);
      controller.abort();
    };
  },[profileKey,user?.id,attempt]);
  if(state.error)return <section className="profile-body pending-profile">
    <EmptyState title={state.missing?'Профиль недоступен':'Нет ответа от сервера'} emoji={state.missing?'👤':'📡'}/>
    {!state.missing&&<ActionBar><Button family="neutral" fullWidth onClick={()=>retry(n=>n+1)}>Повторить</Button></ActionBar>}
  </section>;
  if(state.person?.publicId!==profileKey)return <Loader/>;
  const events=items.filter(m=>m.author?.publicId===profileKey&&m.listed&&!m.hidden&&!ended(m,now));
  return <section className="profile-body public-profile">
    <div className="profile-content form-scroll">
      <div className="profile-summary">
        <Avatar person={state.person} large/>
        <h3><Author person={state.person}/></h3>
      </div>
      {events.length?<div className="profile-meetings">
        {events.map(item=><div key={item.id} className="profile-event"><Meeting item={item} go={go} own/></div>)}
      </div>:<EmptyState compact title="Пока нет встреч" emoji="🗓️"/>}
    </div>
  </section>;
}
