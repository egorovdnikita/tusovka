import {createElement,Fragment,useState,useEffect,useRef} from '../vendor/ui.js';
import {CheckMark,Glyph} from './person.jsx';
import {Button,ActionBar} from './product.jsx';
import {CategoryIcon} from './ui.jsx';
import {Cover} from './cards.jsx';
import {ParticipantList} from './participants.jsx';
import {meetingMapLink} from './event-model.mjs';
import {ended} from './experience.mjs';
import {when,themes} from './meetings.mjs';
import {MeetingDirections} from './directions.jsx';
import {Rendezvous} from './rendezvous.jsx';
import {OrganizerContact} from './organizer-contact.jsx';
import {canViewTelegram} from './contact-fields.mjs';
import {ParticipationLimit} from './participation-limit.jsx';
import locationLogo from './icons/location-logo.svg';

function EventInfo({item,now}){
  const map=meetingMapLink(item);
  const logo=<span className="location-logo"><img src={locationLogo} alt=""/></span>;
  return <div className="event-info">
    <div>
      <Glyph name="stopwatch" size={24}/>
      <time dateTime={item.date+'T'+item.time+'+09:00'}>{when(item,false,now)}</time>
    </div>
    {map?<a className="event-location" href={map} rel="noopener noreferrer" target="_blank"
      data-appearance="ghost" data-box-control="" aria-label={'Открыть в 2ГИС · '+item.place}>
      {logo}<Glyph name="arrow-right-up" size={20}/><span>{item.place}</span>
    </a>:<div>{logo}<span>{item.place}</span></div>}
  </div>;
}

function EventActions({item,user,like,onLogin,notify,now}){
  const [busy,setBusy]=useState(false);
  const [showContact,setContact]=useState(false);
  const contact=canViewTelegram(user,item);
  useEffect(()=>{if(!contact)setContact(false);},[contact]);
  const [limit,setLimit]=useState(null);
  const pending=useRef(false);
  useEffect(()=>{if(item.liked)setLimit(null);},[item.liked]);
  async function toggle(){
    if(pending.current)return;
    if(!user){onLogin();return;}
    // Пока сервер не подтвердил изменение, сохраняем состояние карточки.
    pending.current=true;
    setBusy(true);
    try{await like(item);}
    catch(error){
      if(error.code==='dayLimit'||(error.code==='activeLimit'&&error.choices?.meetings?.length)){
        setLimit(error);
      }else notify(error.message);
    }
    finally{pending.current=false;setBusy(false);}
  }
  return <Fragment><ActionBar className="event-actions">
    {contact&&<Button family="static" fullWidth disabled={busy} aria-haspopup="dialog" onClick={()=>setContact(true)}>
      Посмотреть контакты
    </Button>}
    <Button family={item.liked?'neutral':'static'} fullWidth className="interest" loading={busy}
      aria-pressed={item.liked} onClick={toggle}>
      {item.liked?'Отказаться от участия':'Я бы пошёл'}
      {!contact&&<span className="count" aria-live="polite" aria-atomic="true">
        <CheckMark variant="interest"/><span key={item.interest}>{item.interest}</span>
      </span>}
    </Button>
  </ActionBar>
    {contact&&showContact&&<OrganizerContact id={item.id} profileId={user.id} close={()=>setContact(false)}/>}
    {limit&&!item.liked&&<ParticipationLimit {...{item,like,limit,now,notify}} close={()=>setLimit(null)}/>}
  </Fragment>;
}

export function Detail({item,user,contactsEnabled,like,onLogin,notify,now,reload}){
  const past=ended(item,now);
  useEffect(()=>{
    if(past)notify('Встреча завершена',3000,'🏁');
  },[past]);
  return <section id="detail" aria-labelledby="event-title">
    <div className="event-body">
      {item.photo&&<Cover item={item}/>}
      <h2 id="event-title">{item.title}</h2>
      <div className="topic-label"><CategoryIcon theme={item.theme}/>{themes[item.theme]}</div>
      <EventInfo item={item} now={now}/>
      {!past&&<MeetingDirections item={item} user={user} joined={item.liked}/>}
      {!past&&contactsEnabled&&user&&(item.mine||item.liked)&&!item.hidden&&<Rendezvous {...{item,user,now}}/>}
      {item.listed&&<ParticipantList {...{item,user,reload}}/>}
    </div>
    {item.listed&&!past&&!item.mine&&<EventActions key={item.id+':'+user?.id} {...{item,user,like,onLogin,notify,now}}/>}
  </section>;
}
