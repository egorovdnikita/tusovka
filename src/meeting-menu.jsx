import {staticDemo} from '../src/api.mjs';
import {reasons} from '../src/validation.mjs';
import {createElement, Fragment, useLayoutEffect, useRef, useState, Button} from '../vendor/ui.js';
import {board, Action, RoundButton, copyText} from './ui.jsx';
import {Glyph} from './person.jsx';
import {meetingPNG,savePNG} from './meeting-png.js';
import {BottomSheet} from './sheets.jsx';

function Complaint({sample,dismiss,submit,onLogin}) {
  const [reason,setReason]=useState('');
  return <section className="report">
    <div className="report-heading"><h3>Что случилось?</h3>
      <RoundButton name="close" label="Закрыть жалобу" onClick={dismiss}/>
    </div>
    {onLogin?<><p className="notice">Для жалобы в приложении войди в профиль. Без входа можно <a href="/requisites.html#complaints" target="_blank" rel="noopener noreferrer">написать оператору</a>.</p>
      <Action onClick={onLogin}>Войти в профиль</Action></>:<>
    <fieldset aria-label="Причина жалобы">
      {reasons.map(text=>
        <label key={text}><input type="radio" name="reason" checked={reason===text} onChange={()=>setReason(text)}/>{text}</label>)}
    </fieldset>
    {!sample&&<p className="notice">Жалоба попадёт в очередь. Результат появится в профиле в разделе «Мои жалобы». Встреча скроется для вас до перезагрузки.</p>}
    <Action disabled={!reason} onClick={()=>submit(reason)}>{sample?'Скрыть встречу':'Отправить и скрыть'}</Action></>}
  </section>;
}
export function MeetingMenu({item,report,mobile,notify,onStop,onLogin}) {
  const [step,setStep]=useState('');
  const root=useRef(),box=useRef(),keyboard=useRef(false);
  const pending=useRef();
  useLayoutEffect(()=>()=>pending.current?.abort(),[item.id,item.version,item.listed]);
  async function download(){
    dismiss();
    if(pending.current||!item.listed)return;
    const task=new AbortController();
    pending.current=task;
    try{
      const file=await meetingPNG(item,document.createElement('canvas'),task.signal);
      if(!task.signal.aborted)savePNG(file);
    }catch{
      if(!task.signal.aborted)notify('Не удалось скачать картинку. Откройте встречу ещё раз.');
    }finally{
      if(pending.current===task)pending.current=null;
    }
  }
  function dismiss(){
    setStep('');
    root.current?.querySelector('#more')?.focus({preventScroll:true});
  }
  useLayoutEffect(()=>{
    if(!step || mobile && step==='report')return;
    const menu=box.current;
    if(step==='menu' && menu.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches){
      menu.animate([
        {opacity:0,transform:'translateY(-16px) scale(.55)'},
        {opacity:1,transform:'translateY(1px) scale(1.018)',offset:.76},
        {opacity:1,transform:'translateY(0) scale(1)'}
      ],{duration:360,easing:'cubic-bezier(.2,.68,.3,1)'});
      [...menu.children].forEach((row,i)=>row.animate([
        {opacity:0,transform:'translateY(-7px)'},{opacity:1,transform:'translateY(0)'}
      ],{duration:200,delay:60+35*i,fill:'backwards',easing:'ease-out'}));
    }
    if(keyboard.current)box.current.querySelector('button,input')?.focus({preventScroll:true});
    const outside=e=>{if(!root.current.contains(e.target)){setStep('');}};
    const escape=e=>{
      if(e.key==='Escape'){
        e.stopPropagation();e.preventDefault();dismiss();
      }
    };
    document.addEventListener('pointerdown',outside);
    document.addEventListener('focusin',outside);
    document.addEventListener('keydown',escape,true);
    return ()=>{
      document.removeEventListener('pointerdown',outside);
      document.removeEventListener('focusin',outside);
      document.removeEventListener('keydown',escape,true);
    };
  },[step,mobile]);
  return <div ref={root} className="meeting-menu">
    <RoundButton id="more" size={24} name="menu-dots" className="glass" label="Действия со встречей"
      aria-expanded={!!step} aria-controls={step && !(step==='report' && mobile)?'meeting-options':undefined}
      onClick={e=>{keyboard.current=e.detail===0;step?dismiss():setStep('menu');}}/>
    {step==='report' && mobile ?
      <BottomSheet label="Жалоба на встречу" close={dismiss}>
        {(hide,exit)=><Complaint onLogin={onLogin?()=>exit(onLogin):undefined} sample={item.sample} dismiss={hide} submit={reason=>exit(()=>report(item.id,reason))}/>}
      </BottomSheet> :
    step && <div id="meeting-options" ref={box} key={step} className={step==='menu'?'options action-menu':'options report-menu'} role="group" aria-label={step==='menu'?'Действия':'Жалоба на встречу'}>
      {step==='menu' ?
        <>
          {item.listed && <Button id="copy-card" family="neutral" size="s" className="flag-item" startIcon={<Glyph name="link-round" size={24}/>}
            onClick={()=>{
              dismiss();
              copyText(location.origin+location.pathname+'#meeting-'+item.id,staticDemo||board?'Ссылка скопирована':'Ссылка для этого компьютера скопирована',notify);
            }}>Скопировать ссылку</Button>}
          {item.listed && <Button id="download-card" family="neutral" size="s" className="flag-item"
            startIcon={<Glyph name="download-minimalistic" size={24}/>} onClick={download}>Скачать картинку</Button>}
          {item.listed && item.mine && onStop && <Button family="neutral" size="s" className="flag-item"
            startIcon={<Glyph name="danger-triangle" size={24}/>} onClick={()=>{dismiss();onStop();}}>Прекратить показ</Button>}
          {item.listed && !item.mine && <Button family="neutral" size="s" className="flag-item" startIcon={<Glyph name="danger-triangle" size={24}/>}
            onClick={()=>setStep('report')}>Пожаловаться</Button>}
        </> :
        <Complaint onLogin={onLogin} sample={item.sample} dismiss={dismiss} submit={reason=>report(item.id,reason)}/>}
    </div>}
  </div>;
}
