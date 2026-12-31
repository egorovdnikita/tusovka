import {createElement,Fragment,useLayoutEffect,useRef,useState} from '../vendor/ui.js';
import {startsAt} from './promotion.mjs';
import {api} from './api.mjs';
import {watchRefresh} from './refresh.mjs';
import {BottomSheet} from './sheets.jsx';
import {Button,InlineAlert} from './product.jsx';
import {FluentEmoji} from './fluent-emoji.jsx';
import {compact} from './ui.jsx';

const signs=[
  ['🔥','Огонь'],['👋','Ладонь'],['📷','Камера'],['🚩','Флажок'],
  ['💌','Письмо'],['🍪','Печенье'],['🔎','Лупа'],['⏳','Песочные часы']
];

function MeetingSign({sign,close,panel}){
  const [symbol,label]=signs[parseInt(sign.slice(0,2),16)%signs.length];
  const number=String(parseInt(sign.slice(2),16)%1000).padStart(3,'0');
  return <BottomSheet label="Знак встречи" close={close} centered={!compact.matches}>
    {hide=><section ref={panel} className="action-sheet meeting-sign">
      <div className="sheet-copy">
        <h2>Знак встречи</h2>
        <div className="meeting-sign-face" role="img" aria-label={label+' · '+number.split('').join(' ')}>
          <FluentEmoji symbol={symbol}/><strong>{number}</strong>
        </div>
        <p>Покажи экран, чтобы тебя заметили. У всех на этой встрече один знак.</p>
      </div>
      <Button fullWidth family="neutral" onClick={hide}>Закрыть</Button>
    </section>}
  </BottomSheet>;
}

export function Rendezvous({item,user,now}){
  const start=startsAt(item);
  if(!user?.id||!item.listed||item.hidden||!(item.mine||item.liked)||
    !Number.isFinite(start)||now>=start+30*60000)return null;
  return <Arrival key={[item.id,user.id,start,item.mine].join(':')} id={item.id} profileId={user.id} mine={item.mine} now={now} start={start}/>;
}

function Arrival({id,profileId,mine,now,start}){
  const [state,setState]=useState(null);
  const [show,setShow]=useState(false);
  const [busy,setBusy]=useState('');
  const [error,setError]=useState('');
  const block=useRef(),panel=useRef(),actions=useRef();
  useLayoutEffect(()=>{
    let request,expiry,watch;
    function clear(){
      clearTimeout(expiry);
      request?.abort();
      request=null;
      // При уходе в фон страница может заморозиться до следующего рендера.
      if(block.current)block.current.hidden=true;
      if(panel.current)panel.current.hidden=true;
      setBusy('');setShow(false);setState(null);setError('');
    }
    function apply(data){
      const remaining=data.expires-Date.now();
      if(!Number.isFinite(remaining)||remaining<=0||!/^[a-f0-9]{6}$/.test(data.sign)){
        clear();
        return false;
      }
      clearTimeout(expiry);
      expiry=setTimeout(clear,remaining);
      if(block.current)block.current.hidden=false;
      setState(data);setError('');
      return true;
    }
    function fail(e){
      clear();
      if(![401,403,404,409].includes(e.status))setError(e.message);
    }
    watch=watchRefresh({
      detail:true,
      read:async signal=>({items:await api.rendezvous(id,profileId,signal)}),
      onData:data=>{if(!request)apply(data);},
      onClear:clear,onError:fail,
      onIdle:()=>setError('Обнови отметки участников.')
    });
    // Повторная проверка при смене сессии в соседней вкладке и при каждом
    // открытии знака. Из вкладок не принимаем сведения о присутствии.
    function refresh(){
      clear();watch.invalidate();watch.refresh();
    }
    const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('tusovka.live.email'):null;
    if(channel)channel.onmessage=refresh;
    actions.current={refresh,run:async (what,here)=>{
      if(request||!watch.canShow())return;
      const controller=request=new AbortController();
      setBusy(what);
      watch.invalidate();
      try{
        const result=what==='sign'?await api.rendezvous(id,profileId,controller.signal):
          await api.arrival(id,profileId,here);
        if(controller.signal.aborted||!watch.canShow())return;
        watch.invalidate();
        if(apply(result)&&what==='sign')setShow(true);
      }catch(e){
        if(!controller.signal.aborted)fail(e);
      }finally{
        if(request===controller){request=null;setBusy('');}
      }
    }};
    return ()=>{watch.stop();channel?.close();};
  },[id,profileId]);

  if(!state)return error?<div className="rendezvous">
    <InlineAlert>{error}</InlineAlert>
    <Button family="neutral" size="xs" onClick={()=>actions.current.refresh()}>Обновить</Button>
  </div>:null;
  const opens=start-15*60000;
  const early=now<opens;
  const time=new Date(opens+9*3600000).toISOString().slice(11,16);
  const present=state.othersHere+Number(!mine&&state.arrived);
  const status=mine?(state.arrived?'Ты на месте':'Отметься, когда придёшь'):
    state.hostHere?'Организатор на месте':'Ждём организатора';
  return <Fragment>
    <section className="rendezvous" data-actions="" ref={block} aria-label="На месте встречи">
      <div className="arrival-status" aria-live="polite" aria-atomic="true">
        <FluentEmoji symbol={mine?'📍':'👋'}/>
        <div><h3>{status}</h3><p>{early?'На месте '+present+' человек · Отметка с '+time:'Участников на месте · '+present}</p></div>
      </div>
      <div className="arrival-actions">
        <Button size="xs" family={state.arrived?'neutral':'static'} disabled={early||!!busy} loading={busy==='arrival'}
          onClick={()=>actions.current.run('arrival',!state.arrived)}>
          {state.arrived?'Снять отметку':'Я на месте'}
        </Button>
        <Button size="xs" family="neutral" disabled={!!busy} loading={busy==='sign'}
          onClick={()=>actions.current.run('sign')} aria-haspopup="dialog">Знак встречи</Button>
      </div>
    </section>
    {show&&<MeetingSign sign={state.sign} panel={panel} close={()=>setShow(false)}/>}
  </Fragment>;
}
