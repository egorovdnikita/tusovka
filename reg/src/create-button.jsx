import {createElement, useRef, useState, useEffect, useLayoutEffect} from '../vendor/ui.js';
import {Button,Notification} from './product.jsx';
import {Glyph} from './person.jsx';
import {MeetingPhotoInput} from './meeting-photo-input.jsx';

// На iOS экранная клавиатура может уменьшить только visualViewport.
export function useCreationViewport(enabled=true){
  useLayoutEffect(()=>{
    const viewport=window.visualViewport;
    if(!enabled||!viewport)return;
    const root=document.documentElement;
    function resize(){
      const top=viewport.scale===1?Math.max(0,viewport.offsetTop):0;
      const bottom=viewport.scale===1?Math.max(0,window.innerHeight-viewport.height-top):0;
      root.style.setProperty('--creation-top',Math.round(top)+'px');
      root.style.setProperty('--creation-bottom',Math.round(bottom)+'px');
    }
    resize();
    viewport.addEventListener('resize',resize);
    viewport.addEventListener('scroll',resize);
    window.addEventListener('resize',resize);
    return ()=>{
      viewport.removeEventListener('resize',resize);
      viewport.removeEventListener('scroll',resize);
      window.removeEventListener('resize',resize);
      root.style.removeProperty('--creation-top');
      root.style.removeProperty('--creation-bottom');
    };
  },[enabled]);
}

export function CreateButton({newDraft,resume}){
  const [writing,setWriting]=useState(false);
  if(writing)return <QuickTitle newDraft={newDraft} cancel={()=>setWriting(false)}/>;
  return <Button type="button" id="create" family="static" className="primary-pill" aria-label={resume?'Продолжить черновик':'Создать встречу'}
    startIcon={<Glyph name={resume?'pen':'add'} size={24}/>} onClick={resume||(()=>setWriting(true))}>
    {resume?'Черновик':'Создать'}
  </Button>;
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
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  useCreationViewport();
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
    if(value&&!busy)newDraft(value,photo);
  }} onKeyDown={event=>{
    if(event.key!=='Escape')return;
    event.stopPropagation();
    cancel();
    requestAnimationFrame(()=>document.getElementById('create')?.focus({preventScroll:true}));
  }}>
    <MeetingPhotoInput inputRef={fileInput} busy={busy} setBusy={setBusy}
      setError={setError} onPhoto={setPhoto}/>
    {error&&<Notification message={error} emoji="📷" onDismiss={()=>setError('')}/>}
    <EntryRow {...{photo,busy}} ready={!!value} nextLabel="Продолжить создание встречи"
      choosePhoto={()=>fileInput.current.click()} removePhoto={()=>{
        setPhoto('');setError('');titleInput.current.focus({preventScroll:true});
      }}>
      <input ref={titleInput} name="title" autoFocus maxLength={90} placeholder="Что будем делать?" aria-label="Что будем делать?"
        enterKeyHint="next" value={title} onChange={event=>setTitle(event.target.value)}/>
    </EntryRow>
  </form>;
}
