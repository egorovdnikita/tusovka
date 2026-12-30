import {createElement, useRef, useState, useEffect, useLayoutEffect} from '../vendor/ui.js';
import {publicIssue} from './public-fields.mjs';
import {creationWarning} from './meeting-form.mjs';
import {Button,Notification} from './product.jsx';
import {Glyph} from './person.jsx';
import {MeetingPhotoInput} from './meeting-photo-input.jsx';

// Обе фазы занимают одну строку. Меняем ширину оболочки, не растягивая текст
// и не откладывая фокус до завершения анимации клавиатуры.
export function CreateButton({newDraft,resume,label='Создать'}){
  const [writing,setWriting]=useState(false);
  const root=useRef(),previous=useRef();
  function switchMode(next){
    const node=root.current.querySelector('#create,.quick-title');
    const icon=node.querySelector('.quick-row svg,:scope>svg');
    previous.current={width:node.getBoundingClientRect().width,backgroundColor:getComputedStyle(node).backgroundColor,
      iconLeft:icon?.getBoundingClientRect().left,iconColor:icon&&getComputedStyle(icon).color};
    setWriting(next);
  }
  useLayoutEffect(()=>{
    const before=previous.current;
    previous.current=null;
    if(!before||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const node=root.current.querySelector('#create,.quick-title');
    if(!node.animate)return;
    const duration=writing?250:210;
    const options={duration,easing:'cubic-bezier(.22,.72,.16,1)'};
    const end=node.getBoundingClientRect().width;
    const plus=node.querySelector('.quick-row svg,:scope>svg');
    const iconLeft=plus?.getBoundingClientRect().left;
    const effects=[node.animate([
      {width:before.width+'px',backgroundColor:before.backgroundColor},
      {width:end+'px',backgroundColor:getComputedStyle(node).backgroundColor}
    ],options)];
    const text=node.querySelector('input[name=title],.create-label');
    effects.push(text.animate([{opacity:0},{opacity:0,offset:.18},{opacity:1}],{duration,easing:'ease-out'}));
    // В кнопке плюс центрирован вместе с подписью, в поле он привязан к левому краю.
    if(plus&&before.iconLeft!=null){
      const dx=before.iconLeft-iconLeft-(writing?(end-before.width)/2:0);
      effects.push(plus.animate([{translate:dx+'px 0',color:before.iconColor},
        {translate:'0 0',color:getComputedStyle(plus).color}],options));
    }
    return ()=>effects.forEach(effect=>effect.cancel());
  },[writing]);
  return <div className="create-morph" ref={root}>
    {writing?<QuickTitle newDraft={newDraft} cancel={()=>switchMode(false)}/>:
      <Button type="button" id="create" family="static" className="primary-pill" aria-label={resume?'Продолжить черновик':'Создать встречу'}
        startIcon={<Glyph name={resume?'pen':'add'} size={24}/>} onClick={resume||(()=>switchMode(true))}>
        <span className="create-label">{resume?'Черновик':label}</span>
      </Button>}
  </div>;
}

export function EntryRow({photo,attached,removePhoto,choosePhoto,busy,ready,nextLabel,children}){
  const row=useRef();
  useLayoutEffect(()=>{
    if(!ready||!photo)return;
    const input=row.current.querySelector('input[name=title],input[name=place]');
    // Системный выбор фото снимает фокус и может прокрутить текст в начало.
    // Не перехватываем фокус и не сдвигаем введённую пользователем каретку.
    if(input&&(input!==document.activeElement||input.selectionStart===input.value.length)){
      input.scrollLeft=input.scrollWidth;
    }
  },[photo,ready]);
  function advance(event){
    if(event.key!=='Enter'||event.nativeEvent.isComposing||event.target.type!=='text')return;
    event.preventDefault();
    if(ready&&!busy&&!event.repeat)event.target.form.requestSubmit();
  }
  return <div className="quick-title" onKeyDown={advance}>
    {photo&&<div className="quick-photo">
      <img src={photo} alt="Фото встречи"/>
      <button type="button" disabled={busy} aria-label="Убрать фото" onClick={removePhoto}>
        <Glyph name="close" size={16}/>
      </button>
    </div>}
    <div className="quick-row" ref={row}>
      <button type="button" aria-label={photo||attached?'Заменить фото':'Добавить фото'}
        disabled={busy||!choosePhoto} onClick={choosePhoto}>
        <Glyph name="add" size={24}/>
      </button>
      {children}
      {ready&&<button type="submit" className="send-title" disabled={busy} aria-label={nextLabel}>
        <Glyph name="arrow-right" size={24}/>
      </button>}
    </div>
  </div>;
}

function QuickTitle({newDraft,cancel}){
  const root=useRef(),fileInput=useRef(),titleInput=useRef();
  const [title,setTitle]=useState(''),[photo,setPhoto]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState(null);
  useLayoutEffect(()=>{titleInput.current.focus({preventScroll:true});},[]);
  useEffect(()=>{
    function outside(event){
      if(!root.current?.contains(event.target))cancel();
    }
    document.addEventListener('pointerdown',outside);
    return ()=>document.removeEventListener('pointerdown',outside);
  },[cancel]);
  const value=title.trim();
  return <form ref={root} className="quick-entry" aria-busy={busy} onSubmit={event=>{
    event.preventDefault();
    if(!value||busy)return;
    const issue=publicIssue(value);
    if(issue){
      setError(creationWarning(issue));
      titleInput.current.focus({preventScroll:true});
      return;
    }
    newDraft(value,photo);
  }} onKeyDown={event=>{
    if(event.key!=='Escape')return;
    event.stopPropagation();
    cancel();
    requestAnimationFrame(()=>document.getElementById('create')?.focus({preventScroll:true}));
  }}>
    <MeetingPhotoInput inputRef={fileInput} busy={busy} setBusy={setBusy}
      setError={message=>setError(message?{message,emoji:'📷'}:null)} onPhoto={setPhoto}/>
    {error&&<Notification {...error} onDismiss={()=>setError(null)}/>}
    <EntryRow {...{photo,busy}} ready={!!value} nextLabel="Продолжить создание встречи"
      choosePhoto={()=>fileInput.current.click()} removePhoto={()=>{
        setPhoto('');setError(null);titleInput.current.focus({preventScroll:true});
      }}>
      <input ref={titleInput} name="title" maxLength={90} placeholder="Что будем делать?" aria-label="Что будем делать?"
        enterKeyHint="next" value={title} onChange={event=>{setError(null);setTitle(event.target.value);}}/>
    </EntryRow>
  </form>;
}
