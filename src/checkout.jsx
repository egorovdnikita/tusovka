import {api} from '../src/api.mjs';
import {createElement, Fragment, useEffect, useRef, useState} from '../vendor/ui.js';
import {activeUntil} from '../src/promotion.mjs';
import {previewBoard, designOf, icon, Action, timeLabel} from './ui.jsx';
import {Studio} from './studio.jsx';

export function Promotion({item,now,reload}){
  const [open,show]=useState(false);
  const [busy,working]=useState(false);
  const [result,update]=useState(null);
  const [error,warn]=useState('');
  const mounted=useRef(false),running=useRef(false);
  const state=item.checkout==='applied'||item.checkout==='review'?item.checkout:
    result?.state||item.checkout;
  const active=state==='applied';
  const pending=state==='pending'||state==='creating';
  const review=state==='review';
  async function check(choice){
    if(running.current)return;
    running.current=true;
    working(true);warn('');
    try{
      const order=await api.promotion(item,choice);
      if(!mounted.current)return;
      if(order.state==='pending'&&order.url){
        const url=new URL(order.url);
        const local=previewBoard&&url.protocol==='http:'&&url.hostname==='localhost'&&url.pathname.startsWith('/sandbox/');
        if(!local&&url.origin!=='https://yoomoney.ru')throw Error('Проверьте адрес оплаты.');
        if(choice){location.assign(url.href);return;}
      }
      update(order);
      show(false);
      if(['applied','canceled','refunded'].includes(order.state))reload();
    }catch(e){if(mounted.current)warn(e.message);}
    finally{running.current=false;if(mounted.current)working(false);}
  }
  useEffect(()=>{
    mounted.current=true;
    if(['creating','pending'].includes(item.checkout))check();
    else if(item.checkout==='applied'||item.checkout==='review')update(null);
    return ()=>{mounted.current=false;};
  },[item.checkout]);
  const until=activeUntil(item,now);
  const label=active?(until?'В топе до '+timeLabel(until):item.promotedUntil?'Показ в топе завершён':'Оформление применено'):
    review?'Платёж требует проверки':pending?'Ожидаем оплату':'Выделить встречу';
  const subtitle=active?'Тестовая оплата подтверждена':review?'Выделение не включено. Повторно платить не нужно.':
    state==='canceled'?'Платёж отменён. Можно выбрать тариф заново.':
    state==='refunded'?'Тестовый платёж возвращён':
    pending?'Деньги не списываются':'Тестовая оплата · от 29 ₽';
  const content=<><span className="style-sample" data-design={active?designOf(item):'aurora'} aria-hidden="true">✦</span>
    <span>{label}<small>{subtitle}</small></span></>;
  return <>
    {active||review||pending?<div className="style-entry" role="status">{content}</div>:
      <button type="button" className="style-entry" aria-haspopup="dialog" disabled={busy}
        onClick={()=>{warn('');show(true);}}>{content}{icon('alt-arrow-right')}</button>}
    {pending && <div className="payment-actions">
      {result && (result.url||state==='creating') && <Action type="button" disabled={busy}
        onClick={()=>check({design:result.design,hours:result.hours})}>Продолжить оплату · {result.price} ₽</Action>}
      <button type="button" className="text-btn" disabled={busy} onClick={()=>check()}>{busy?'Проверяем…':'Проверить оплату'}</button>
    </div>}
    {error&&!open&&<p role="alert" className="form-error">{error}</p>}
    {open&&<Studio item={item} initial={{design:'aurora',hours:0}} now={now} close={()=>show(false)}
      pay={check} busy={busy} error={error}/>}
  </>;
}
