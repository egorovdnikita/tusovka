import {createElement,Fragment,useEffect,useRef,useState} from '../vendor/ui.js';
import {noticeApi as api} from './api.mjs';
import {Button,InlineAlert} from './product.jsx';
import {BottomSheet} from './sheets.jsx';
import {compact} from './ui.jsx';
import {Glyph} from './person.jsx';
import {FluentEmoji} from './fluent-emoji.jsx';
import {MeetingFeedback} from './rendezvous.jsx';

const kinds={
  joined:['Новый участник','👋'], soon:['Скоро встреча','⏱️'], here:['Организатор на месте','📍'],
  cancelled:['Встреча отменена','🏁'], feedback:['Как прошла встреча?','💌']
};
const clock=new Intl.DateTimeFormat('ru-RU',{timeZone:'Asia/Yakutsk',hour:'2-digit',minute:'2-digit'});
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
            if(!Object.hasOwn(kinds,row.kind))return null;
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
        </Fragment>}
        {error&&<Fragment><InlineAlert>{error}</InlineAlert><Button onClick={refresh}>Повторить</Button></Fragment>}
      </section>}
    </BottomSheet>}
    {feedback&&<MeetingFeedback {...feedback} profileId={profileId} close={()=>ask(null)} done={()=>{setData(null);ask(null);refresh();}}/>}
  </Fragment>;
}
