import {createElement,Fragment,useState,useEffect,useLayoutEffect,useRef} from '../vendor/ui.js';
import {Avatar,Author,Glyph} from './person.jsx';
import {Button,ActionBar} from './product.jsx';
import {CategoryIcon} from './ui.jsx';
import {BottomSheet} from './sheets.jsx';
import {ParticipantList,ParticipantNotice} from './participants.jsx';
import {meetingMapLink,participantAccess} from './event-model.mjs';
import {visibleInFeed} from './promotion.mjs';
import {when,themes} from './meetings.mjs';
import {MeetingDirections} from './directions.jsx';
import {Rendezvous} from './rendezvous.jsx';
import {MessengerIcon} from './phone.jsx';
import {OrganizerContact} from './organizer-contact.jsx';
import {canViewTelegram} from './contact-fields.mjs';
import {ParticipationLimit} from './participation-limit.jsx';
import locationLogo from './icons/location-logo.svg';

function OrganizerCard({person,school,close}){
  return <section className="action-sheet organizer-card">
    <div className="sheet-copy">
      <h2>Организатор</h2>
      <Avatar person={person} large/>
      <div className="organizer-name">
        <Author person={person} size={20}/>
      </div>
      {school&&<p>{school.name}</p>}
    </div>
    <Button family="neutral" fullWidth onClick={close}>Закрыть</Button>
  </section>;
}

export function OrganizerBadge({person,school,mobile}){
  const [open,setOpen]=useState(false);
  return <Fragment>
    <button data-box-control="" data-appearance="ghost" className="person-title" type="button"
      aria-haspopup="dialog" aria-expanded={open} onClick={e=>{
        e.currentTarget.focus({preventScroll:true});
        setOpen(true);
      }}>
      <Avatar person={person}/><Author person={person}/>
    </button>
    {open&&<BottomSheet label="Организатор" close={()=>setOpen(false)} centered={!mobile}>
      {hide=><OrganizerCard person={person} school={school} close={hide}/>}
    </BottomSheet>}
  </Fragment>;
}

function EventInfo({item,user,now,past}){
  const map=meetingMapLink(item);
  const address=useRef(null);
  useLayoutEffect(()=>{
    const label=address.current;
    if(!label)return;
    const observer=new ResizeObserver(([entry])=>{
      label.toggleAttribute('data-multiline',entry.contentRect.height>parseFloat(getComputedStyle(label).lineHeight)+1);
    });
    observer.observe(label);
    return ()=>observer.disconnect();
  },[map]);
  const logo=<span className="location-logo"><img src={locationLogo} alt=""/></span>;
  return <div className="event-info">
    <div className="event-line">
      <Glyph name="stopwatch" size={24}/>
      <time dateTime={item.date+'T'+item.time+'+09:00'}>{when(item,false,now)}</time>
    </div>
    <div className="event-address">
      {map?<a className="event-line event-location" href={map} rel="noopener noreferrer" target="_blank"
        data-appearance="ghost" data-box-control="" aria-label={'Открыть в 2ГИС · '+item.place}>
        {logo}<span ref={address}>{item.place}</span><Glyph name="arrow-right-up" size={20}/>
      </a>:<div className="event-line">{logo}<span>{item.place}</span></div>}
      {!past&&<MeetingDirections item={item} user={user} joined={item.liked}/>}
    </div>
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
      if(['dayLimit','distinctLimit'].includes(error.code)||(error.code==='activeLimit'&&error.choices?.meetings?.length)){
        setLimit(error);
      }else notify(error.message);
    }
    finally{pending.current=false;setBusy(false);}
  }
  if(item.liked&&!contact)return null;
  return <Fragment><ActionBar className="event-actions">
    {contact?<Button family="static" fullWidth disabled={busy} aria-haspopup="dialog"
      startIcon={<MessengerIcon/>} onClick={()=>setContact(true)}>Посмотреть контакты</Button>:
    <Button family="static" fullWidth className="interest" loading={busy} onClick={toggle}>
      Я бы пошёл
    </Button>}
  </ActionBar>
    {contact&&showContact&&<OrganizerContact id={item.id} profileId={user.id} close={()=>setContact(false)}/>}
    {limit&&!item.liked&&<ParticipationLimit {...{item,like,limit,now,notify}} close={()=>setLimit(null)}/>}
  </Fragment>;
}

export function Detail({item,user,contactsEnabled,like,onLogin,notify,now,reload,left}){
  const past=item.listed&&!visibleInFeed(item,now);
  const access=participantAccess(item,user,past,left);
  const inside=access==='inside';
  useEffect(()=>{
    if(past)notify('Встреча завершена',3000,'🏁');
  },[past]);
  return <section id="detail" aria-labelledby="event-title">
    <div className="event-body">
      <h2 id="event-title">{item.title}</h2>
      <div className="topic-label"><CategoryIcon theme={item.theme}/>{themes[item.theme]}</div>
      <EventInfo {...{item,user,now,past}}/>
      {inside?<ParticipantList {...{item,user,reload,past,notify}}/>:
        access&&<ParticipantNotice state={access}/>}
    </div>
    {inside&&contactsEnabled&&<Rendezvous {...{item,user,now}}/>}
    {item.listed&&!past&&!item.mine&&<EventActions key={item.id+':'+user?.id} {...{item,user,like,onLogin,notify,now}}/>}
  </section>;
}
