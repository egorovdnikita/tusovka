import {createElement, useLayoutEffect, useState, useRef} from '../vendor/ui.js';
import {Button} from './product.jsx';
import {compact} from './ui.jsx';
import {Avatar,Glyph} from './person.jsx';
import {validEmoji} from './identity.js';
import {BottomSheet} from './sheets.jsx';
import {emojiGroups,quickEmojis,tones} from './emoji-groups.js';

function EmojiSheet({emoji,select,close}){
  const [value,setValue]=useState('');
  const custom=value.trim();
  const [group,setGroup]=useState(()=>emojiGroups.find(section=>section.variants.some(row=>row.includes(emoji)))||emojiGroups[0]);
  const [tone,setTone]=useState(()=>Math.max(0,group.variants.findIndex(row=>row.includes(emoji))));
  const items=group.variants[tone]||group.items;
  const grid=useRef();
  useLayoutEffect(()=>{
    const list=grid.current;
    const current=list.querySelector('[aria-pressed=true]');
    list.scrollTop=current?current.offsetTop-list.clientHeight/2+current.offsetHeight/2:0;
  },[group,tone]);
  function move(event){
    const list=grid.current;
    const current=event.target;
    const columns=getComputedStyle(list).gridTemplateColumns.split(' ').length;
    const index=Array.prototype.indexOf.call(list.children,current);
    const next={ArrowUp:index-columns,ArrowDown:index+columns,ArrowLeft:index-1,ArrowRight:index+1,
      Home:0,End:list.childElementCount-1}[event.key];
    if(typeof next!=='number')return;
    event.preventDefault();
    list.children[next]?.focus();
  }
  const invalid=!!custom&&!validEmoji(custom);
  return <BottomSheet label="Выбрать эмодзи" centered={!compact.matches} close={close}>{hide=>
    <section className="emoji-picker">
      <div className="emoji-illustration" aria-hidden="true">😊</div>
      <h2 id="emoji-title" aria-live="polite">{invalid?'Выбери один эмодзи':'Выбрать эмодзи'}</h2>
      <div className="emoji-input" data-error={invalid}>
        <input aria-label="Свой эмодзи" aria-invalid={invalid} aria-describedby="emoji-title" autoComplete="off" placeholder="Вставьте свой эмодзи" value={value}
          onChange={event=>setValue(event.target.value)} maxLength={64}
          onKeyDown={event=>{
            if(event.key!=='Enter'||event.nativeEvent.isComposing)return;
            event.preventDefault();
            if(validEmoji(custom)){select(custom);hide();}
          }}/>
        <button type="button" disabled={!validEmoji(custom)} aria-label="Выбрать свой эмодзи"
          onClick={()=>{select(custom);hide();}}><Glyph name="check" size={24}/></button>
      </div>
      <div className="emoji-categories" role="group" aria-label="Категории эмодзи">
        {emojiGroups.map(section=><button key={section.name} type="button" aria-pressed={section===group}
          title={section.name} aria-label={section.name} onClick={()=>setGroup(section)}>{section.items[0]}</button>)}
      </div>
      <h4 aria-live="polite">{group.name}</h4>
      {group.variants.length>1&&<div className="emoji-tones" role="group" aria-label="Оттенок кожи">
        {tones.map((value,index)=><button type="button" key={value} aria-pressed={tone===index}
          aria-label={['Стандартный','Светлый','Средне-светлый','Средний','Средне-тёмный','Тёмный'][index]}
          onClick={()=>setTone(index)}>👋{value}</button>)}
      </div>}
      <div className="emoji-grid" ref={grid} role="group" aria-label={group.name} onKeyDown={move}>
        {items.map(face=><button key={face} type="button" aria-pressed={face===emoji}
        onClick={()=>{select(face);hide();}}>{face}</button>)}</div>
    </section>
  }</BottomSheet>;
}

export function AvatarEditor({emoji,photo,photoSelected,busy,setEmoji,removePhoto,choose}){
  const [open,setOpen]=useState(false);
  const file=useRef(),strip=useRef(),trigger=useRef(),opener=useRef();
  function show(event){
    opener.current=event.currentTarget;
    setOpen(true);
  }
  useLayoutEffect(()=>{
    if(!open&&!busy&&opener.current){
      opener.current.focus({preventScroll:true});
      opener.current=null;
    }
  },[open,busy]);
  // В макете последний выбранный вариант полностью виден у правой границы.
  useLayoutEffect(()=>{
    const row=strip.current,choice=row.querySelector('[aria-pressed=true]');
    if(!choice)return;
    function reveal(){
      const bounds=row.getBoundingClientRect(),item=choice.getBoundingClientRect();
      const style=getComputedStyle(row);
      const endInset=parseFloat(style.paddingRight)+parseFloat(style.columnGap);
      if(item.right>bounds.right-endInset)row.scrollLeft+=item.right-bounds.right+endInset;
      else if(item.left<bounds.left+20)row.scrollLeft+=item.left-bounds.left-20;
    }
    reveal();
    const size=new ResizeObserver(reveal);
    size.observe(row);
    return ()=>size.disconnect();
  },[emoji]);
  const [suggestions]=useState(()=>quickEmojis(emoji));
  const options=suggestions.includes(emoji)?suggestions:[emoji,...suggestions.slice(1)];
  return <div className="avatar-editor">
    <div className="avatar-controls">
      <button type="button" className="emoji-trigger" ref={trigger} aria-label={'Выбрать эмодзи. Сейчас '+emoji}
        aria-haspopup="dialog" aria-expanded={open} disabled={busy} onClick={show}>
        <Avatar person={{emoji,photo}} large/>
      </button>
      {photo&&<button type="button" className="avatar-remove" aria-label="Убрать фото" disabled={busy}
        onClick={()=>{removePhoto();trigger.current.focus({preventScroll:true});}}><Glyph name="close" size={16}/></button>}
    </div>
    <input ref={file} type="file" hidden disabled={busy} onCancel={()=>{opener.current=null;}} accept="image/jpeg,image/png,image/webp,image/avif" onChange={choose}/>
    <Button size="xs" className="soft-pill avatar-action" data-has-photo={!!photo} family="neutral" type="button" disabled={busy} startIcon={<Glyph name={photo?'pen':'add'} size={20}/>}
      onClick={event=>{opener.current=event.currentTarget;file.current.click();}}>{photo?'Изменить фото':'Добавить фото'}</Button>
    {photo&&photoSelected&&<p className="avatar-audience">
      В твоих новых встречах фото увидят все. В списках участников — организатор и записавшиеся.{' '}
      <a href="/requisites.html#avatar" target="_blank" rel="noopener noreferrer">Условия</a>
    </p>}
    <div className="face-strip">
      <div className="face-options" role="group" aria-label="Быстрый выбор эмодзи" ref={strip}>
      {options.map(face=><button key={face} type="button" disabled={busy} aria-pressed={emoji===face}
        onClick={()=>setEmoji(face)}>{face}</button>)}
      </div>
      <button className="more-emoji" type="button" disabled={busy} aria-label="Все эмодзи" title="Все эмодзи" aria-expanded={open} aria-haspopup="dialog"
        onClick={show}><Glyph name="menu-dots" size={24}/></button>
    </div>
    {open&&<EmojiSheet emoji={emoji} select={setEmoji} close={()=>setOpen(false)}/>}
  </div>;
}
