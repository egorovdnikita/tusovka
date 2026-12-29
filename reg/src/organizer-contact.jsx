import {createElement,Fragment,useLayoutEffect,useRef,useState} from '../vendor/ui.js';
import {BottomSheet} from './sheets.jsx';
import {FluentEmoji} from './fluent-emoji.jsx';
import {api} from './api.mjs';
import {Button,InlineAlert} from './product.jsx';
import {compact} from './ui.jsx';
import {MessengerIcon} from './phone.jsx';
import {contactLabel,contactLink} from './contact-fields.mjs';

// Родитель открывает шторку только по нажатию. Данные не попадают в карточку или кэш.
export function OrganizerContact({id,profileId,close}){
  const requested=useRef({id,profileId});
  const [links,setLinks]=useState([]);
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
        const entries=[];
        for(const kind of ['whatsapp','telegram']){
          const href=contactLink(kind,data[kind]);
          if(href)entries.push({kind,href,label:contactLabel(kind,data[kind])});
        }
        if(!entries.length){setError('Контакты больше недоступны.');return;}
        until.current=Math.min(now+30000,data.expires);
        timer=setTimeout(dismiss,until.current-now);
        setLinks(entries);
      }catch(e){
        if(!signal.aborted)setError(e.message||'Не удалось получить контакты.');
      }
    }
    if(document.hidden)dismiss();else read();
    return ()=>{
      controller.abort();clearTimeout(timer);channel?.close();
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('pagehide',dismiss);
      window.removeEventListener('pageshow',restored);
      window.removeEventListener('offline',dismiss);
    };
  },[id,profileId]);
  function check(event){
    if(document.hidden||Date.now()>=until.current){event.preventDefault();close();}
  }
  if(!current)return null;
  return <BottomSheet label="Контакты организатора" close={close} centered={!compact.matches}>
    {hide=><section className="action-sheet organizer-contact">
      <div className="illustration"><FluentEmoji symbol="📲"/></div>
      <h2>Контакты организатора</h2>
      <InlineAlert>{error}</InlineAlert>
      {!error&&<div ref={block} className="contact-links">
        {links.length?<Fragment>
          {links.map(({kind,href,label})=><a key={kind} href={href} target="_blank" rel="noopener noreferrer nofollow"
            referrerPolicy="no-referrer" onClick={check} onAuxClick={check} data-box-control="" data-appearance="soft">
            <MessengerIcon kind={kind}/>
            <span>{kind==='telegram'?'Telegram':'WhatsApp'}<small>{label}</small></span>
          </a>)}
          <p>Контакты указал организатор. «Тусовка» их не проверяла.</p>
        </Fragment>:<span className="spinner" role="status" aria-label="Загрузка"/>}
      </div>}
      <Button family="neutral" fullWidth onClick={hide}>Закрыть</Button>
    </section>}
  </BottomSheet>;
}
