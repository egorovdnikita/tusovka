import {createElement, Fragment, useLayoutEffect, useState, useRef} from '../vendor/ui.js';
import {compact} from './ui.jsx';
import {Avatar,Glyph,palette,avatarStyle} from './person.jsx';
import {Button} from './product.jsx';
import {avatarPhoto,validEmoji} from './identity.js';
import {BottomSheet} from './sheets.jsx';
import {emojiGroups,quickEmojis,tones} from './emoji-groups.js';

const automaticSwatch={
  '--light-swatches':palette.map(entry=>entry[2]).join(','),
  '--dark-swatches':palette.map(entry=>entry[3]).join(',')
};

function EmojiSheet({emoji,select,close}){
  const title='Выбрать эмодзи';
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
  return <BottomSheet label={title} centered={!compact.matches} close={close}>{hide=>
    <section className="emoji-picker">
      <div className="emoji-illustration" aria-hidden="true">{emoji}</div>
      <h2 id="emoji-title" aria-live="polite">{invalid?'Выбери один эмодзи':title}</h2>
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

export function AvatarEditor({portrait,setPortrait,setReading,emoji,setEmoji,busy,avatarColor,setColor,removePhoto}){
  const input=useRef();
  const [error,setError]=useState('');
  async function choosePhoto(event){
    const file=event.target.files?.[0];
    event.target.value='';
    if(!file)return;
    setReading(true);setError('');
    try{
      const image=await avatarPhoto(file);
      if(!image.startsWith('data:image/jpeg;base64,')||image.length>160000)throw Error();
      setPortrait(image);
    }catch{setError('Выбери фото JPG, PNG, WebP или AVIF до 12 МБ');}
    finally{setReading(false);}
  }
  const [open,setOpen]=useState(false);
  const strip=useRef(),trigger=useRef(),opener=useRef();
  function show(event){
    opener.current=event.currentTarget;
    setOpen('face');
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
      <button type="button" className="emoji-trigger" ref={trigger} aria-label={portrait?'Изменить фото':'Выбрать эмодзи. Сейчас '+emoji}
        aria-haspopup={portrait?undefined:"dialog"} aria-expanded={portrait?undefined:open==='face'} disabled={busy} onClick={portrait?()=>input.current.click():show}>
        <Avatar person={{emoji,avatarColor,portrait}} large/>
      </button>
      {portrait&&<button type="button" className="portrait-remove" aria-label="Удалить фото" disabled={busy}
        onClick={async()=>{
          setError('');
          try{await removePhoto();trigger.current?.focus({preventScroll:true});}
          catch{setError('Не удалось удалить фото. Попробуй ещё раз');}
        }}><Glyph name="close" size={20}/></button>}
    </div>
    <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/avif" hidden disabled={busy} onChange={choosePhoto}/>
    {!portrait&&<Button family="neutral" size="xs" disabled={busy} onClick={()=>input.current.click()}>Добавить фото</Button>}
    {error&&<small role="alert">{error}</small>}
    <div className="avatar-caption">Эмодзи</div>
    <div className="face-strip">
      <div className="face-options" role="group" aria-label="Быстрый выбор эмодзи" ref={strip}>
      {options.map(face=><button key={face} type="button" disabled={busy} aria-pressed={emoji===face}
        onClick={()=>setEmoji(face)}>{face}</button>)}
      </div>
      <button className="more-emoji" type="button" disabled={busy} aria-label="Все эмодзи" title="Все эмодзи" aria-expanded={open==='face'} aria-haspopup="dialog"
        onClick={show}><Glyph name="menu-dots" size={24}/></button>
    </div>
    {!portrait&&<Fragment><div className="avatar-caption">Цвет фона<span>{palette.find(([id])=>id===avatarColor)?.[1]||'Авто'}</span></div>
    <div className="avatar-palette" role="group" aria-label="Цвет фона">
      {[['','Авто'],...palette].map(([id,label])=><button key={id} type="button" aria-label={label} title={label}
        disabled={busy} aria-pressed={avatarColor===id} style={id?avatarStyle(id,emoji):automaticSwatch}
        onClick={()=>setColor(id)}>{avatarColor===id?<Glyph name="check"/>:null}</button>)}
    </div>
    </Fragment>}
    {open&&<EmojiSheet emoji={emoji} select={setEmoji} close={()=>setOpen(false)}/>}
  </div>;
}
