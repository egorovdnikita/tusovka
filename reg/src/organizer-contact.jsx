import {createElement,useLayoutEffect,useRef,useState} from '../vendor/ui.js';
import {BottomSheet} from './sheets.jsx';
import {FluentEmoji} from './fluent-emoji.jsx';
import {api} from './api.mjs';
import {Button,InlineAlert} from './product.jsx';
import {compact} from './ui.jsx';
import {displayNumber} from './phone.jsx';

// В карточке есть только признак доступности. Каждое открытие требует нового ответа сервера.
export function OrganizerContact({id,profileId,close}){
  const [number,setNumber]=useState('');
  const [error,setError]=useState('');
  const block=useRef();
  useLayoutEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    let timer;
    function dismiss(){
      controller.abort();
      if(block.current)block.current.hidden=true;
      close();
    }
    function visibility(){if(document.hidden)dismiss();}
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('pagehide',dismiss);
    window.addEventListener('offline',dismiss);
    const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('tusovka.live.email'):null;
    if(channel)channel.onmessage=dismiss;
    async function read(){
      try{
        const data=await api.contacts(id,profileId,signal);
        if(signal.aborted||document.hidden)return;
        if(!/^\+79\d{9}$/.test(data.number)||!Number.isFinite(data.expires)||data.expires<=Date.now())
          return dismiss();
        setNumber(data.number);
        timer=setTimeout(dismiss,Math.min(30000,data.expires-Date.now()));
      }catch(e){
        if(!signal.aborted)setError(e.message);
      }
    }
    if(document.hidden)dismiss();else read();
    return ()=>{
      controller.abort();clearTimeout(timer);channel?.close();
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('pagehide',dismiss);
      window.removeEventListener('offline',dismiss);
    };
  },[id,profileId]);
  return <BottomSheet label="Контакты организатора" close={close} centered={!compact.matches}>
    {hide=><section className="action-sheet organizer-contact">
      <div className="illustration"><FluentEmoji symbol="📲"/></div>
      <h2>Контакты организатора</h2>
      <InlineAlert>{error}</InlineAlert>
      <div ref={block} aria-live="polite">{number?<a href={'tel:'+number}>{displayNumber(number)}</a>:
        !error&&<span className="spinner" role="status" aria-label="Загрузка"/>}</div>
      <Button family="neutral" fullWidth onClick={hide}>Закрыть</Button>
    </section>}
  </BottomSheet>;
}
