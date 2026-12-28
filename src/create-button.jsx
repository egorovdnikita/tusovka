import {createElement, useRef, useState, useEffect, Button} from '../vendor/ui.js';
import {Glyph} from './person.jsx';

export function CreateButton({newDraft}){
  const [writing,setWriting]=useState(false),[title,setTitle]=useState('');
  const root=useRef();
  function cancel(){
    setWriting(false);
    setTitle('');
  }
  useEffect(()=>{
    if(!writing)return;
    function outside(event){
      if(!root.current?.contains(event.target))cancel();
    }
    document.addEventListener('pointerdown',outside);
    return ()=>document.removeEventListener('pointerdown',outside);
  },[writing]);
  if(!writing)return <Button id="create" family="static" className="primary-pill" aria-label="Создать встречу"
    startIcon={<Glyph name="add" size={24}/>} onClick={()=>setWriting(true)}>Создать</Button>;
  const value=title.trim();
  return <form ref={root} className="quick-title" onSubmit={event=>{
    event.preventDefault();
    if(value)newDraft(value);
  }} onKeyDown={event=>{
    if(event.key!=='Escape')return;
    event.stopPropagation();
    cancel();
    requestAnimationFrame(()=>document.getElementById('create')?.focus({preventScroll:true}));
  }}>
    <button type="button" aria-label="Перейти к деталям встречи" onClick={()=>newDraft(value)}>
      <Glyph name="add" size={24}/>
    </button>
    <input name="title" autoFocus maxLength={90} placeholder="Что будем делать?" aria-label="Что будем делать?"
      enterKeyHint="next" value={title} onChange={event=>setTitle(event.target.value)}/>
    {value&&<button type="submit" className="send-title" aria-label="Продолжить создание встречи">
      <Glyph name="arrow-right" size={24}/>
    </button>}
  </form>;
}
