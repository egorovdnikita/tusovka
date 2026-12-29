import {createElement,Fragment,useLayoutEffect,useRef,useState} from '../vendor/ui.js';
import {BottomSheet} from './sheets.jsx';
import {FluentEmoji} from './fluent-emoji.jsx';
import {api} from './api.mjs';
import {Button,InlineAlert} from './product.jsx';
import {compact} from './ui.jsx';
import {MessengerIcon} from './phone.jsx';
import {Glyph} from './person.jsx';
import {copyContact,organizerContacts} from './contact-fields.mjs';

function ManualContact({entry}){
  const field=useRef();
  useLayoutEffect(()=>{
    field.current.focus({preventScroll:true});
    field.current.select();
  },[]);
  return <label className="manual-contact">
    Скопируй {entry.kind==='telegram'?'имя Telegram':'номер WhatsApp'} вручную
    <input ref={field} type="text" readOnly value={entry.value} autoComplete="off" spellCheck={false}
      onFocus={e=>e.target.select()} onClick={e=>e.target.select()}/>
  </label>;
}

// Родитель открывает шторку только по нажатию. Данные не попадают в карточку или кэш.
export function OrganizerContact({id,profileId,close}){
  const requested=useRef({id,profileId});
  const [contacts,setContacts]=useState([]);
  const [result,setResult]=useState(null);
  const attempt=useRef(0);
  const [error,setError]=useState('');
  const block=useRef(),until=useRef(0);
  const current=!!id&&!!profileId&&requested.current.id===id&&requested.current.profileId===profileId;
  useLayoutEffect(()=>{
    if(!current){close();return;}
    const controller=new AbortController();
    const {signal}=controller;
    let timer;
    function dismiss(){
      if(signal.aborted)return;
      controller.abort();
      until.current=0;
      if(block.current)block.current.hidden=true;
      close();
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
        const now=Date.now();
        if(!Number.isFinite(data.expires)||data.expires<=now){
          setError('Срок доступа к контактам истёк.');
          return;
        }
        const entries=organizerContacts(data);
        if(!entries.length){setError('Контакты больше недоступны.');return;}
        until.current=Math.min(now+30000,data.expires);
        timer=setTimeout(dismiss,until.current-now);
        setContacts(entries);
      }catch(e){
        if(!signal.aborted)setError(e.message||'Не удалось получить контакты.');
      }
    }
    if(document.hidden)dismiss();else read();
    return ()=>{
      until.current=0;
      controller.abort();clearTimeout(timer);channel?.close();
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('pagehide',dismiss);
      window.removeEventListener('pageshow',restored);
      window.removeEventListener('offline',dismiss);
    };
  },[id,profileId]);
  async function copy(entry){
    const request=++attempt.current;
    const state=await copyContact(entry.value,until.current);
    if(!until.current||request!==attempt.current)return;
    if(state==='closed'||document.hidden||Date.now()>=until.current){close();return;}
    setResult({entry,state});
  }
  if(!current)return null;
  return <BottomSheet label="Контакты организатора" close={close} centered={!compact.matches}>
    {hide=><section className="action-sheet organizer-contact">
      <div className="illustration"><FluentEmoji symbol="📲"/></div>
      <h2>Контакты организатора</h2>
      <InlineAlert>{error}</InlineAlert>
      {!error&&<div ref={block} className="contact-list">
        {contacts.length?<Fragment>
          {contacts.map(entry=>{
            const {kind,title,label}=entry;
            const copied=result?.entry===entry&&result.state==='copied';
            return <Button key={kind} fullWidth family="neutral" className="copy-contact"
              onClick={()=>copy(entry)} title={'Скопировать '+title}
              startIcon={<MessengerIcon kind={kind}/>} endIcon={<Glyph name={copied?'check':'copy'}/>}>
              <span><span className="sr-only">Скопировать </span>{title}<small>{label}</small></span>
            </Button>;
          })}
          <span className="sr-only" role="status">{result?.state==='copied'?
            (result.entry.kind==='telegram'?'Имя Telegram скопировано':'Номер WhatsApp скопирован'):''}</span>
          {result?.state==='manual'&&<ManualContact key={result.entry.kind} entry={result.entry}/>}
          <p>Контакты указал организатор. «Тусовка» их не проверяла.</p>
        </Fragment>:<span className="spinner" role="status" aria-label="Загрузка"/>}
      </div>}
      <Button family="neutral" fullWidth onClick={hide}>Закрыть</Button>
    </section>}
  </BottomSheet>;
}
