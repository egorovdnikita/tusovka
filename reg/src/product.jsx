import {FluentEmoji} from './fluent-emoji.jsx';
import {menuIndex,noticePosition,noticeTone} from './layout.mjs';
import {createElement,createPortal,useEffect,useLayoutEffect,useRef,useState} from '../vendor/ui.js';
import {Glyph} from './person.jsx';

// Продуктовые варианты на Foundation. Размер и подложка не зависят от наличия иконки.
export function Button({type='button',family='static',appearance='soft',size='l',className='',loading=false,disabled,
  startIcon,endIcon,fullWidth,children,...props}){
  return <button {...props} type={type} className={'product-button box-button '+className}
    data-family={family} data-size={size} data-appearance={appearance} data-box-control=""
    data-full={fullWidth||undefined} disabled={disabled||loading} aria-busy={loading||undefined}>
    {loading?<span className="spinner" aria-hidden="true"/>:startIcon}
    {children}{!loading&&endIcon}
  </button>;
}
export const ActionButton=Button;
export function IconButton({icon,className='',size='xs',family='neutral',...props}){
  return <Button {...props} className={'icon-button '+className} size={size} family={family}>{icon}</Button>;
}
export function ActionBar({className='',...props}){
  return <div {...props} className={'action-bar '+className} data-actions=""/>;
}
export function InlineAlert({children,className='',...props}){
  return children?<div role="alert" {...props} className={'inline-alert '+className}>{children}</div>:null;
}
export function RadioOption({name,selected,choose,busy,children}){
  return <label className="radio-option">
    <input type="radio" name={name} checked={selected} onChange={choose} disabled={busy}/>
    <span aria-hidden="true">{selected&&<Glyph name="check-circle" size={24}/>}</span>
    {children}
  </label>;
}
export function EmptyState({title,emoji,caption,compact=false,children}){
  return <section className="empty-state" data-compact={compact||undefined} role="status">
    <span aria-hidden="true"><FluentEmoji symbol={emoji}/></span><h2>{title}</h2>{caption&&<p>{caption}</p>}{children}
  </section>;
}

export function ContextMenu({label,items,triggerClass='profile-options',disabled=false}){
  const [phase,setPhase]=useState('closed');
  const root=useRef(),trigger=useRef(),menu=useRef(),motion=useRef(),direction=useRef();
  const entries=items.filter(Boolean);
  const open=phase==='open'&&entries.length>0;
  function toggle(show){
    const node=menu.current;
    // Первое открытие оформлено в CSS. Быстрый повторный клик разворачивает
    // затухание с текущего кадра. Действие пункта не ждёт конца анимации.
    if(!node?.animate||matchMedia('(prefers-reduced-motion: reduce)').matches){
      motion.current?.cancel();motion.current=null;
      if(node)node.inert=!show;
      setPhase(show?'open':'closed');
      return;
    }
    const {opacity,transform}=getComputedStyle(node);
    motion.current?.cancel();
    node.inert=!show;
    setPhase(show?'open':'closing');
    const target=show?{opacity:1,transform:'none'}:{opacity:0,transform:'translateY(-3px) scale(.985)'};
    const animation=node.animate([{opacity,transform},target],{duration:show?130:110,easing:'ease-out',fill:'both'});
    motion.current=animation;
    animation.onfinish=()=>{
      if(animation!==motion.current)return;
      motion.current=null;
      if(show)animation.cancel();
      else setPhase('closed');
    };
  }
  function dismiss(restore){
    if(restore)trigger.current?.focus({preventScroll:true});
    toggle(false);
  }
  useLayoutEffect(()=>()=>motion.current?.cancel(),[]);
  useLayoutEffect(()=>{
    if(!open)return;
    const links=()=>[...menu.current.querySelectorAll('[role=menuitem]:not(:disabled),[role=menuitemcheckbox]:not(:disabled)')];
    function focus(item){
      if(!item)return;
      item.focus({preventScroll:true});
      // Прокручиваем само меню, не сдвигая карточку или ленту за ним.
      const list=menu.current,top=item.offsetTop,bottom=top+item.offsetHeight;
      if(top<list.scrollTop)list.scrollTop=top;
      else if(bottom>list.scrollTop+list.clientHeight)list.scrollTop=bottom-list.clientHeight;
    }
    // При касании не переносим фокус с триггера на первую строку.
    if(direction.current||document.documentElement.hasAttribute('data-keyboard')){
      focus(links().at(direction.current==='ArrowUp'?-1:0));
      direction.current=null;
    }
    function outside(e){
      if(!e.composedPath().includes(root.current))dismiss(false);
    }
    function key(e){
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();dismiss(true);return;}
      const list=links(),i=list.indexOf(document.activeElement);
      const at=i<0&&e.key==='ArrowUp'?list.length-1:menuIndex(e.key,i,list.length);
      if(at===undefined)return;
      e.preventDefault();
      focus(list[at]);
    }
    document.addEventListener('pointerdown',outside,true);
    function tabOutside(e){
      if(document.documentElement.hasAttribute('data-keyboard'))outside(e);
    }
    document.addEventListener('focusin',tabOutside,true);
    document.addEventListener('keydown',key,true);
    return ()=>{
      document.removeEventListener('pointerdown',outside,true);
      document.removeEventListener('focusin',tabOutside,true);
      document.removeEventListener('keydown',key,true);
    };
  },[open]);
  if(!entries.length)return null;
  return <div ref={root} className="context-menu">
    <button ref={trigger} type="button" disabled={disabled} aria-label={label} aria-haspopup="menu"
      className={triggerClass} aria-expanded={open} onClick={()=>toggle(!open)} onKeyDown={e=>{
        if(open||!['ArrowUp','ArrowDown'].includes(e.key))return;
        e.preventDefault();direction.current=e.key;toggle(true);
      }}><Glyph name="menu-dots" size={24}/></button>
    {phase!=='closed'&&<div ref={menu} role="menu" className="menu-list" aria-label={label}>
      {entries.map(item=><MenuItem key={item.label} item={item} select={()=>dismiss(true)}/>)}
    </div>}
  </div>;
}
function MenuItem({item,select}){
  const icon=item.icon&&<Glyph name={item.icon} size={24}/>;
  // Ссылка остаётся в DOM до штатного перехода, включая открытие в новой вкладке.
  if(item.href)return <a role="menuitem" className="menu-item" href={item.href}>{icon}{item.label}</a>;
  const toggle=typeof item.checked==='boolean';
  return <button role={toggle?'menuitemcheckbox':'menuitem'} aria-checked={item.checked} className="menu-item" data-danger={item.danger||undefined}
    type="button" disabled={item.disabled} onClick={e=>{item.onClick?.(e);select();}}>
    {icon}{item.label}
    {toggle&&<span aria-hidden="true" className="contact-switch" data-on={item.checked}/>}
  </button>;
}

const symbols={'Создано':'✅','Показ прекращён':'✅','Профиль обновлён':'✅','Почта сохранена':'✅','Профиль создан':'👋',
  'Встреча недоступна':'🔗','Встреча скрыта':'🙈','Встреча снова в ленте':'👀','Черновик до перезагрузки':'📝'};
export function Notification({message,emoji,onDismiss,action,signature,duration=3000}){
  const ref=useRef(),dismiss=useRef(onDismiss);
  dismiss.current=onDismiss;
  useEffect(()=>{
    if(!message||!duration)return;
    const timer=setTimeout(()=>dismiss.current?.(),duration);
    return ()=>clearTimeout(timer);
  },[message,duration]);
  useLayoutEffect(()=>{
    if(!message)return;
    const node=ref.current;
    const viewport=window.visualViewport;
    const measure=()=>{
      const side=document.querySelector('#side');
      const scope=side||document.querySelector('#feed');
      if(!scope)return;
      const bar=side?.querySelector('[data-actions],.form-actions,.profile-create')||(!side?document.querySelector('#dock'):null);
      const rect=scope.getBoundingClientRect();
      node.style.setProperty('--anchor-width',rect.width+'px');
      // Во время входа страницы boundingClientRect включает сдвиг анимации.
      // Для портала нужен центр уже разложенной колонки.
      const pos=noticePosition({left:scope.offsetLeft,width:rect.width,top:rect.top,bottom:rect.bottom},
        (bar?.querySelector('.interest')||bar)?.getBoundingClientRect(),viewport,innerHeight);
      node.style.setProperty('--anchor-x',pos.center+'px');
      node.style.setProperty('--anchor-y',pos.bottom+'px');
    };
    measure();
    const screen=document.querySelector('#side')||document.querySelector('#feed');
    // Учесть и вертикальный сдвиг десктопной панели после завершения перехода.
    const frame=requestAnimationFrame(()=>{
      const transitions=screen?.getAnimations?.()||[];
      if(transitions.length)Promise.allSettled(transitions.map(animation=>animation.finished)).then(()=>{
        if(node.isConnected)measure();
      });
    });
    const resize=new ResizeObserver(measure);
    resize.observe(node);
    document.querySelectorAll('#feed,#side,[data-actions],.form-actions,.profile-create,#dock').forEach(el=>resize.observe(el));
    viewport?.addEventListener('resize',measure);
    viewport?.addEventListener('scroll',measure);
    window.addEventListener('resize',measure);
    return ()=>{
      cancelAnimationFrame(frame);resize.disconnect();
      viewport?.removeEventListener('scroll',measure);
      viewport?.removeEventListener('resize',measure);
      window.removeEventListener('resize',measure);
    };
  },[message]);
  if(!message)return null;
  const icon=emoji||symbols[message]||'⚠️';
  return createPortal(<div ref={ref} className="notification" role="status"
    data-signature={signature||undefined} data-tone={noticeTone(message,icon)}>
    <span aria-hidden="true"><FluentEmoji symbol={icon}/></span><span>{message}</span>
    {action&&<button type="button" onClick={action.onClick}>{action.label}</button>}
  </div>,document.body);
}
