import {createElement,Fragment,useEffect,useRef,useState} from '../vendor/ui.js';
import {noticeApi as api} from './api.mjs';
import {Checkbox} from './verification.jsx';
import {activate,allowed,browserChannel,revoked} from './web-push.mjs';
import {pushConsent,pushText} from './push-consent.mjs';
import {Button,InlineAlert} from './product.jsx';
import {BottomSheet} from './sheets.jsx';
import {compact} from './ui.jsx';
import {Glyph} from './person.jsx';
import {FluentEmoji} from './fluent-emoji.jsx';
import {MeetingFeedback} from './rendezvous.jsx';
import {InstallButton,registerAppWorker} from './install.jsx';

const kinds={
  joined:['Новый участник','👋'], soon:['Скоро встреча','⏱️'], here:['Организатор на месте','📍'],
  cancelled:['Встреча отменена','🏁'], feedback:['Получилось встретиться?','💌']
};
const clock=new Intl.DateTimeFormat('ru-RU',{timeZone:'Asia/Yakutsk',hour:'2-digit',minute:'2-digit'});
const version='__PUSH_CONSENT__';
function deliveryRoute(){
  if(!globalThis.isSecureContext||typeof Notification==='undefined'||!('serviceWorker' in navigator)||!('PushManager' in window))return '';
  return browserChannel(navigator.userAgent,navigator.userAgentData?.brands,
    matchMedia('(display-mode: standalone)').matches||navigator.standalone===true,navigator.maxTouchPoints);
}

function Delivery({push,profileId,refresh}){
  const [busy,lock]=useState(false),[error,report]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const subscribed=push?.subscribed,channel=deliveryRoute();
  async function toggle(){
    if(busy)return;
    lock(true);report('');
    try{
      if(subscribed){
        await api.unsubscribe(profileId,'');
        refresh();
        try{
          const worker=await navigator.serviceWorker?.getRegistration('/');
          await (await worker?.pushManager?.getSubscription())?.unsubscribe();
        }catch{}
        return;
      }
      const granted=await activate({push,channel,version,confirmed,
        permission:()=>Notification.requestPermission(),
        recheck:async()=>(await api.notices(profileId)).push,
        register:registerAppWorker,save:endpoint=>api.subscribe(profileId,endpoint)});
      if(!granted){report('Уведомления выключены. Разреши их в настройках браузера.');return;}
      setConfirmed(false);refresh();
    }catch(e){
      report(e.code&&typeof e.code==='string'?e.message:'Проверь разрешение на уведомления и попробуй ещё раз.');
    }finally{lock(false);}
  }
  if(!subscribed&&!allowed(push,channel,version))return <InstallButton family="neutral" fullWidth/>;
  return <Fragment>
    {!subscribed&&<div className="notice-permission">
      <Checkbox name="device-push" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}>
        {pushText(pushConsent.label,channel)}
      </Checkbox>
      <details>
        <summary>{pushConsent.title}</summary>
        {pushConsent.paragraphs.map((line,i)=><p key={i}>{pushText(line,channel)}</p>)}
        <a href="/requisites.html#seller" target="_blank" rel="noopener noreferrer">Реквизиты оператора</a>{' · '}
        <a href="/requisites.html#privacy" target="_blank" rel="noopener noreferrer">Политика конфиденциальности</a>
      </details>
    </div>}
    <Button fullWidth family={subscribed?'neutral':'static'} disabled={!subscribed&&!confirmed} loading={busy}
      onClick={toggle}>{subscribed?'Отключить уведомления':'Включить уведомления'}</Button>
    <InlineAlert>{error}</InlineAlert>
  </Fragment>;
}

export function Notifications({profileId,go,onLaunch}){
  const [data,setData]=useState(null),[error,setError]=useState(''),[open,show]=useState(onLaunch);
  const [feedback,ask]=useState(null),[epoch,update]=useState(0);
  const refresh=()=>update(v=>v+1);
  const seen=useRef(0);
  useEffect(()=>{if(onLaunch)show(true);},[onLaunch]);
  useEffect(()=>{
    if(!profileId)return;
    let controller;
    async function sync(){
      if(document.hidden)return;
      controller?.abort();const task=controller=new AbortController();
      try{
        const result=await api.notices(profileId,task.signal);
        if(task.signal.aborted)return;
        if(result.push?.subscribed&&typeof Notification!=='undefined'&&
            await revoked(Notification.permission,()=>navigator.serviceWorker?.getRegistration('/'))){
          if(task.signal.aborted)return;
          await api.unsubscribe(profileId,'');
          result.push={...result.push,subscribed:false};
        }
        if(task.signal.aborted)return;
        setData(result);setError('');
        if(open&&result.items.some(item=>item.at>Math.max(result.seen,seen.current))){
          await api.readNotices(profileId,result.through);
          seen.current=result.through;
          if(!task.signal.aborted)setData(prev=>({...prev,seen:result.through}));
        }
      }catch(e){
        if(task.signal.aborted)return;
        setData(null);setError(e.message||'Не удалось обновить уведомления.');
        if([401,409].includes(e.status)){ask(null);show(false);}
      }
    }
    function visibility(){
      if(document.hidden){controller?.abort();setData(null);ask(null);}
      else sync();
    }
    sync();const timer=setInterval(sync,30000);
    document.addEventListener('visibilitychange',visibility);
    return ()=>{clearInterval(timer);controller?.abort();document.removeEventListener('visibilitychange',visibility);};
  },[profileId,open,epoch]);
  const unread=!!data?.items.some(item=>item.at>Math.max(seen.current,data.seen));
  function close(){
    show(false);
    if(location.hash==='#notifications')go('');
  }
  return <Fragment>
    <button className="profile-link notices-button" data-unread={unread||undefined}
      onClick={()=>show(true)} aria-haspopup="dialog" aria-label={unread?'Уведомления, есть новые':'Уведомления'}>
      <Glyph name="bell" size={24}/>
    </button>
    {open&&!feedback&&<BottomSheet label="Уведомления" close={close} centered={!compact.matches}>
      {(hide,exit)=><section className="action-sheet notices">
        <h2>Уведомления</h2>
        {!data&&!error&&<span className="spinner" aria-label="Загрузка" role="status"/>}
        {data&&<Fragment>
          {!data.items.length&&<Fragment><div className="illustration"><FluentEmoji symbol="📥"/></div><p>Пока нет уведомлений</p></Fragment>}
          <div className="notice-list">{data.items.map(row=>{
            const [label,icon]=kinds[row.kind];
            const info=<Fragment><FluentEmoji symbol={icon}/><span><strong>{label}</strong>
              {row.title&&<span>{row.title}</span>}</span><time>{clock.format(row.at*1000)}</time></Fragment>;
            const key=row.id+row.kind;
            return row.kind==='cancelled'?<div key={key}>{info}</div>:
              <button type="button" key={key} onClick={()=>exit(()=>{
                if(row.kind==='feedback')ask(row);
                else {show(false);go('#meeting-'+row.id);}
              })}>{info}</button>;
          })}</div>
          <Delivery key={data.push?.consent||'off'} {...{profileId,refresh}} push={data.push}/>
        </Fragment>}
        {error&&<Fragment><InlineAlert>{error}</InlineAlert><Button onClick={refresh}>Повторить</Button></Fragment>}
      </section>}
    </BottomSheet>}
    {feedback&&<MeetingFeedback {...feedback} profileId={profileId} close={()=>ask(null)} done={()=>{ask(null);refresh();}}/>}
  </Fragment>;
}
