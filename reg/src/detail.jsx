import {createElement,useState,useEffect,useRef} from '../vendor/ui.js';
import {CheckMark,Glyph} from './person.jsx';
import {Button,ActionBar} from './product.jsx';
import {CategoryIcon} from './ui.jsx';
import {Cover} from './cards.jsx';
import {ParticipantList} from './participants.jsx';
import {copyEventText,ManualCopy} from './event-copy.jsx';
import {Story} from './sharing.jsx';
import {ended} from './experience.mjs';
import {when,themes} from './meetings.mjs';
import {mapSearch} from './location.mjs';
import {pointLink} from './point.mjs';
import {MeetingDirections} from './directions.jsx';
import locationLogo from './icons/location-logo.svg';
import instagram from './icons/instagram-share.svg';
import telegram from './icons/telegram-share.svg';
import whatsapp from './icons/whatsapp-share.svg';

function EventInfo({item,now,onCopy}){
  const map=pointLink(item.point)||mapSearch(item.place);
  const logo=<span className="location-logo"><img src={locationLogo} alt=""/></span>;
  const copyLabel='Скопировать место · '+item.place;
  return <div className="event-info">
    <div>
      <Glyph name="stopwatch" size={24}/>
      <time dateTime={item.date+'T'+item.time+'+09:00'}>{when(item,false,now)}</time>
    </div>
    {map?<div className="event-location">
      <a href={map} rel="noopener noreferrer" target="_blank" data-appearance="ghost" data-box-control=""
        aria-label={'Открыть в Яндекс Картах · '+item.place}>
        {logo}<span>{item.place} <Glyph name="arrow-right-up" size={16}/></span>
      </a>
      <button type="button" data-appearance="ghost" data-box-control="" onClick={onCopy} aria-label={copyLabel}>
        <Glyph name="copy" size={20}/>
      </button>
    </div>:<button type="button" data-appearance="ghost" data-box-control="" onClick={onCopy} aria-label={copyLabel}>
      {logo}<Glyph name="copy" size={20}/><span>{item.place}</span>
    </button>}
  </div>;
}

function ShareIcons(){
  return <span className="share-icons" aria-hidden="true">
    <span><img src={instagram} alt=""/></span>
    <span><img src={telegram} alt=""/></span>
    <span className="whatsapp"><img src={whatsapp} alt=""/></span>
  </span>;
}

function EventActions({item,user,past,like,onLogin,share}){
  const [busy,setBusy]=useState(false);
  const pending=useRef(false);
  async function toggle(){
    if(pending.current||past)return;
    if(!user){onLogin();return;}
    // Пока сервер не подтвердил изменение, сохраняем состояние карточки.
    pending.current=true;
    setBusy(true);
    try{await like(item);}
    finally{pending.current=false;setBusy(false);}
  }
  return <ActionBar className="event-actions">
    {!past&&<Button family={item.liked?'neutral':'static'} fullWidth className="interest" loading={busy}
      aria-pressed={item.liked} onClick={toggle}>
      Я бы пошёл
      <span className="count" aria-live="polite" aria-atomic="true">
        <CheckMark variant="interest"/><span key={item.interest}>{item.interest}</span>
      </span>
    </Button>}
    <Button fullWidth family="neutral" className="story-entry" aria-haspopup="dialog" onClick={share}>
      Поделиться<ShareIcons/>
    </Button>
  </ActionBar>;
}

export function Detail({item,user,like,onLogin,notify,now,reload}){
  const [sheet,setSheet]=useState('');
  const past=ended(item,now);
  useEffect(()=>{
    if(past)notify('Встреча завершена',3000,'🏁');
  },[past]);
  async function copy(){
    if(!await copyEventText(item.place,notify,true))setSheet('place');
  }
  return <section id="detail" aria-labelledby="event-title">
    <div className="event-body">
      {item.photo&&<Cover item={item}/>}
      <h2 id="event-title">{item.title}</h2>
      <div className="topic-label"><CategoryIcon theme={item.theme}/>{themes[item.theme]}</div>
      <EventInfo item={item} now={now} onCopy={copy}/>
      {!past&&<MeetingDirections item={item} user={user} joined={item.liked}/>}
      {item.listed&&<ParticipantList {...{item,user,reload}}/>}
    </div>
    {item.listed&&<EventActions {...{item,user,past,like,onLogin}} share={()=>setSheet('story')}/>}
    {sheet==='story'&&item.listed&&<Story item={item} close={()=>setSheet('')}/>}
    {sheet==='place'&&<ManualCopy place value={item.place} close={()=>setSheet('')}/>}
  </section>;
}
