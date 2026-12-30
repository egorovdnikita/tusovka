import {createElement,useEffect,useRef,useState} from '../vendor/ui.js';
import {Avatar,Author,Glyph,ParticipantPhoto} from './person.jsx';
import {ProfileMeetingList} from './cards.jsx';
import {FluentEmoji} from './fluent-emoji.jsx';
import {Button,IconButton,ActionBar,EmptyState} from './product.jsx';
import {api} from './api.mjs';
import {Loader} from './ui.jsx';
import {participantPage,participantTitle} from './event-model.mjs';
import {ended} from './experience.mjs';
import {ContactConfirmation} from './contact-controls.jsx';

function ParticipantRow({person,photoMeeting,children}){
  return <li className="participant-row" data-self={person.mine||undefined}>
    {photoMeeting&&person.photoKey
      ?<ParticipantPhoto key={person.photoKey} id={photoMeeting} photoKey={person.photoKey} face={person.emoji}/>
      :<Avatar person={{emoji:person.emoji}}/>}
    <Author person={person}/>
    {children}
  </li>;
}

export function ParticipantList({item,user,reload,past}){
  const [view,setView]=useState();
  const [busy,setBusy]=useState(false),[failed,setFailed]=useState(null);
  const controller=useRef(),current=useRef();
  const [target,select]=useState(null),[revoked,setRevoked]=useState('');
  const ownerKey=[item.id,user?.id].join(':');
  const organizer=!!(user?.id&&item.mine&&!item.hidden);
  const manage=organizer&&item.canRevokeContacts&&revoked!==ownerKey;
  const canBlock=organizer&&(item.hasDirections||manage);
  const eligible=!!user?.id&&!past&&!item.hidden&&(organizer||(item.liked&&item.participating===true));
  const key=[ownerKey,item.interest,item.liked,manage,eligible].join(':');
  const page=view?.key===key?view:null;
  const error=failed===key;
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
    setFailed(null);
    setBusy(true);
    try{
      const cursor=more?page?.next:null;
      const data=await api.participants(item.id,cursor??undefined,task.signal);
      if(task.signal.aborted)return;
      if(data.interest!==item.interest||data.liked!==item.liked)reload?.();
      let result=participantPage(cursor==null?null:page,data);
      // Обновляем и уже пролистанные страницы, чтобы не оставлять заменённые фото.
      const depth=more?0:(current.current?.members.length||0);
      while(result?.photos&&result.next!=null&&result.members.length<depth){
        const next=await api.participants(item.id,result.next,task.signal);
        if(task.signal.aborted)return;
        const merged=participantPage(result,next);
        if(!merged){result=null;current.current=null;break;}
        if(merged.members.length<=result.members.length)break;
        result=merged;
      }
      if(!result){
        setView(null);
        controller.current=null;
        return refresh.current(false);
      }
      const updated={key,...result};
      current.current=updated;
      setView(updated);
    }catch(e){
      if(task.signal.aborted)return;
      if(!more)setView(null);
      if(e.status===404)reload?.();
      setFailed(key);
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
      if(document.hidden){
        controller.current?.abort();
        controller.current=null;
        current.current=null;
        setBusy(false);
        setView(old=>old?.photos?null:old);
        return;
      }
      if(current.current?.photos||(current.current?.members.length||0)<=30)refresh.current(false);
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
  const status=error?'Не удалось загрузить участников':!page?'Загружаем участников…':
    page.interest===0?'Пока никто не присоединился':null;
  return <section className="participant-list" aria-labelledby="member-title" aria-busy={busy}>
    <div className="contact-controls">
      <h3 id="member-title">{participantTitle(page,error)}</h3>
      {manage&&<Button family="neutral" appearance="ghost" size="xs" aria-haspopup="dialog"
        onClick={()=>select({key})}>Скрыть контакты</Button>}
    </div>
    {page?.members.length>0&&<ul>{page.members.map(person=>
      <ParticipantRow key={person.publicId} person={person} photoMeeting={eligible&&page.photos?item.id:null}>
        {canBlock&&person.blockId&&!person.blocked&&<IconButton family="danger" appearance="ghost" className="contact-block"
          icon={<Glyph name="trash" size={24}/>} aria-haspopup="dialog" aria-label={'Закрыть доступ · '+person.name}
          onClick={()=>select({key,member:person.blockId})}/>}
      </ParticipantRow>)}</ul>}
    {page?.anonymous>0&&<p>Без публичного профиля · {page.anonymous}</p>}
    {status&&<p className="participant-status" role={error?'alert':'status'}>
      <FluentEmoji symbol={error?'📡':page?'👋':'⏳'}/>{status}
    </p>}
    {(error||page?.next!=null)&&<Button family="neutral" size="xs" className="participant-more" loading={busy}
      onClick={()=>refresh.current(page?.next!=null)}>{error?'Повторить':'Показать ещё'}</Button>}
    {target?.key===key&&(target.member?canBlock&&selected:manage)&&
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
      {events.length?<ProfileMeetingList title="Встречи" items={events} go={go}/>:
        <EmptyState compact title="Пока нет встреч" emoji="🗓️"/>}
    </div>
  </section>;
}
