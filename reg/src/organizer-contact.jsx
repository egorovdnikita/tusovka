import {createElement,Fragment,useLayoutEffect,useRef,useState} from '../vendor/ui.js';
import {BottomSheet} from './sheets.jsx';
import {FluentEmoji} from './fluent-emoji.jsx';
import {api} from './api.mjs';
import {Button,IconButton} from './product.jsx';
import {compact} from './ui.jsx';
import {MessengerIcon} from './phone.jsx';
import {Glyph} from './person.jsx';
import {copyContact} from './contact-fields.mjs';
import {organizerAccess,contactFailure} from './telegram-ui.mjs';

// Родитель открывает шторку только по нажатию. Данные не попадают в карточку или кэш.
export function OrganizerContact({id,profileId,close}){
  const requested=useRef({id,profileId});
  const [access,setAccess]=useState({state:'loading'}),[retry,setRetry]=useState(0);
  const [result,setResult]=useState('');
  const attempt=useRef(0),block=useRef(),until=useRef(0);
  const current=!!id&&!!profileId&&requested.current.id===id&&requested.current.profileId===profileId;
  function clear(){
    ++attempt.current;
    until.current=0;
    if(block.current)block.current.hidden=true;
  }
  function expire(){
    clear();setResult('');setAccess({state:'expired'});
  }
  useLayoutEffect(()=>{
    if(!current){close();return;}
    const controller=new AbortController();
    const {signal}=controller;
    let timer;
    function dismiss(){
      if(signal.aborted)return;
      controller.abort();clearTimeout(timer);clear();close();
    }
    function visibility(){if(document.hidden)dismiss();}
    function restored(e){if(e.persisted)dismiss();}
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('pagehide',dismiss);
    window.addEventListener('pageshow',restored);
    window.addEventListener('offline',dismiss);
    const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('tusovka.live.email'):null;
    if(channel)channel.onmessage=dismiss;
    async function read(){
      try{
        const data=await api.contacts(id,profileId,signal);
        if(signal.aborted||document.hidden)return;
        const next=organizerAccess(data);
        if(next.state==='ready'){
          until.current=next.until;
          timer=setTimeout(expire,Math.max(0,next.until-Date.now()));
        }
        setAccess(next);
      }catch(e){
        if(!signal.aborted)setAccess(contactFailure(e));
      }
    }
    if(document.hidden)dismiss();else read();
    return ()=>{
      clear();
      controller.abort();clearTimeout(timer);channel?.close();
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('pagehide',dismiss);
      window.removeEventListener('pageshow',restored);
      window.removeEventListener('offline',dismiss);
    };
  },[id,profileId,retry]);
  async function copy(){
    const request=++attempt.current;
    const state=await copyContact(access.entry.value,until.current);
    if(!until.current||request!==attempt.current)return;
    if(document.hidden){clear();close();return;}
    if(state==='closed'||Date.now()>=until.current){expire();return;}
    setResult(state);
  }
  if(!current)return null;
  const {state,entry}=access;
  const title=state==='expired'?'Доступ истёк':'Контакты организатора';
  const illustration=state==='loading'?'⏳':state==='expired'?'🔒':'📲';
  const details=state==='expired'?'Открой контакты ещё раз.':state==='loading'?'Загружаем контакты…':
    state==='unavailable'?'Контакты больше недоступны.':access.message;
  const identity=entry&&<Fragment>
    <MessengerIcon/>
    <span>{entry.title}<small role="status">{result==='copied'?'Имя скопировано':entry.label}</small></span>
  </Fragment>;
  return <BottomSheet label={title} close={close} centered={!compact.matches}>
    {hide=><section className="action-sheet organizer-contact">
      <div className="illustration"><FluentEmoji symbol={illustration}/></div>
      <div className="sheet-copy" aria-live="polite">
        <h2>{title}</h2>
        {details&&<p>{details}</p>}
        {state==='ready'&&<div ref={block} className="contact-list">
          {result==='manual'?<div className="telegram-summary">
            {identity}
            <IconButton aria-label="Скопировать имя Telegram" onClick={copy}
              icon={<Glyph name="copy" size={24}/>}/>
          </div>:<Button className="telegram-summary" family="neutral" fullWidth
            aria-label={'Скопировать имя Telegram '+entry.label} onClick={copy}
            endIcon={<Glyph name={result==='copied'?'check':'copy'} size={24}/>}>{identity}</Button>}
          <p role="status">{result==='manual'?
            'Выдели имя и скопируй вручную':'Организатор подтвердил свой Telegram.'}</p>
        </div>}
      </div>
      <div className="sheet-actions">
        {state==='expired'?<Button family="neutral" fullWidth onClick={()=>{
          setAccess({state:'loading'});setRetry(value=>value+1);
        }}>Открыть снова</Button>:<Button family="neutral" fullWidth onClick={hide}>Закрыть</Button>}
      </div>
    </section>}
  </BottomSheet>;
}
