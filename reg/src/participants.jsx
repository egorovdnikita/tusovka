import {createElement,useEffect,useRef,useState} from '../vendor/ui.js';
import {Avatar,Author,Glyph} from './person.jsx';
import {ProfileMeetingList} from './cards.jsx';
import {FluentEmoji} from './fluent-emoji.jsx';
import {Button,IconButton,ActionBar,EmptyState} from './product.jsx';
import {api} from './api.mjs';
import {schoolById} from './communities.mjs';
import {Loader} from './ui.jsx';
import {participantPage,participantTitle} from './event-model.mjs';
import {ended} from './experience.mjs';
import {ContactConfirmation} from './contact-controls.jsx';

const notices={
  guest:['Список скрыт','Войди и запишись на встречу, чтобы увидеть их.'],
  available:['Список скрыт','Нажми «Я бы пошёл», чтобы увидеть участников.'],
  left:['Ты больше не участвуешь','Запишись снова, чтобы увидеть участников.'],
  ended:['Список закрыт','Участники видны только во время активной встречи.'],
  restricted:['Доступ ограничен','Ты в списке, но данные других участников скрыты.'],
  reported:['Список недоступен','После твоей жалобы список, детали адреса, ориентир и знак встречи недоступны.']
};
export function ParticipantNotice({state}){
  const [title,caption]=notices[state];
  return <section className="participant-list closed-list">
    <h3>Участники</h3>
    <div className="participant-notice" role="status">
      <FluentEmoji symbol="🔒"/>
      <h4>{title}</h4>
      <p>{caption}</p>
    </div>
  </section>;
}

function ParticipantRow({person,children}){
  const school=schoolById(person.school);
  return <li className="participant-row" data-self={person.mine||undefined}>
    <Avatar person={person}/>
    <div className="participant-name"><Author person={person}/>{school&&<small>{school.name}</small>}</div>
    {children}
  </li>;
}

export function ParticipantList({item,user,reload,past,notify}){
  const [view,setView]=useState();
  const [busy,setBusy]=useState(false),[failed,setFailed]=useState(null);
  const controller=useRef(),current=useRef();
  const [target,select]=useState(null);
  const ownerKey=[item.id,user?.id].join(':');
  const organizer=!!(user?.id&&item.mine&&!item.hidden);
  const manage=organizer&&item.canRevokeContacts;
  const eligible=!!user?.id&&!past&&!item.hidden&&(organizer||(item.liked&&item.participating===true&&!!item.author?.publicId));
  const key=[ownerKey,item.interest,item.liked,manage,eligible].join(':');
  const page=view?.key===key?view:null;
  const error=failed===key;
  const selected=target?.member&&page?.members.find(p=>p.blockId===target.member);
  function done(){
    notify(selected.blocked?'Доступ возвращён':'Доступ закрыт',3000,'✅');
    select(null);
    controller.current?.abort();
    controller.current=null;
    // Метка для обратного действия выдаётся заново вместе со списком.
    setView(null);
    refresh.current(false);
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
      if(data.interest!==item.interest||data.liked!==item.liked||
        (item.interest>0&&eligible!==(data.participantPhotos===true)))reload?.();
      let result=participantPage(cursor==null?null:page,data);
      // Обновляем и уже пролистанные страницы, чтобы не оставлять прежние статусы.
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
  if(page&&!page.photos&&page.interest>0)return <ParticipantNotice state={item.reported?'reported':'restricted'}/>;
  const status=error?'Не удалось загрузить участников':!page?'Загружаем участников…':
    page.interest===0?'Пока никто не присоединился':null;
  return <section className="participant-list" aria-labelledby="member-title" aria-busy={busy}>
    <div className="contact-controls">
      <h3 id="member-title">{participantTitle(page,error)}</h3>
    </div>
    {eligible&&page?.photos&&page.members.length>0&&<ul>{page.members.map(person=>
      <ParticipantRow key={person.publicId} person={person}>
        {organizer&&!past&&person.blockId&&(person.blocked?
          <Button size="xs" family="neutral" appearance="ghost" className="contact-restore"
            aria-haspopup="dialog" aria-label={'Вернуть доступ · '+person.name}
            onClick={()=>select({key,member:person.blockId})}>Вернуть доступ</Button>:<IconButton family="danger" appearance="ghost" className="contact-block"
          icon={<Glyph name="trash" size={24}/>} aria-haspopup="dialog" aria-label={'Закрыть доступ · '+person.name}
          onClick={()=>select({key,member:person.blockId})}/>)}
      </ParticipantRow>)}</ul>}
    {eligible&&page?.photos&&page.anonymous>0&&<p>Анонимные отклики · {page.anonymous}</p>}
    {status&&<p className="participant-status" role={error?'alert':'status'}>
      <FluentEmoji symbol={error?'📡':page?'👋':'⏳'}/>{status}
    </p>}
    {(error||page?.next!=null)&&<Button family="neutral" size="xs" className="participant-more" loading={busy}
      onClick={()=>refresh.current(page?.next!=null)}>{error?'Повторить':'Показать ещё'}</Button>}
    {target?.key===key&&organizer&&!past&&selected&&
      <ContactConfirmation key={target.member} id={item.id} profileId={user.id}
        person={selected} close={()=>select(null)} done={done}/>}
  </section>;
}

// Только общие активные встречи. При потере доступа сбрасываем данные автора.
// Для ранее сохранённых прямых ссылок. В шапке встречи открывается карточка.
export function PublicProfile({profileKey,items=[],go,now,user}){
  const [state,setState]=useState({});
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    if(!/^[a-f0-9]{32}$/.test(profileKey)){setState({error:true,missing:true});return;}
    const controller=new AbortController();
    const {signal}=controller;
    setState({});
    let request=0;
    async function load(){
      const turn=++request;
      if(document.hidden){setState({});return;}
      try{
        const person=await api.publicProfile(profileKey,signal);
        if(!signal.aborted&&turn===request)setState({person});
      }catch(e){
        if(!signal.aborted&&turn===request)setState({error:true,missing:e.status===404});
      }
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
  const events=items.filter(m=>m.author?.publicId===profileKey&&m.listed&&!m.hidden&&!ended(m,now));
  if(state.error||(state.person&&!events.length))return <section className="profile-body pending-profile">
    <EmptyState title={state.missing||!events.length?'Профиль недоступен':'Нет ответа от сервера'} emoji={state.missing?'👤':'📡'}/>
    {state.error&&!state.missing&&<ActionBar><Button family="neutral" fullWidth onClick={()=>retry(n=>n+1)}>Повторить</Button></ActionBar>}
  </section>;
  if(state.person?.publicId!==profileKey)return <Loader/>;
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
