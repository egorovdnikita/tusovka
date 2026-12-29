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
  const [open,setOpen]=useState(false);
  const root=useRef(),trigger=useRef(),menu=useRef();
  const entries=items.filter(Boolean);
  function dismiss(restore){
    setOpen(false);
    if(restore)trigger.current?.focus({preventScroll:true});
  }
  useLayoutEffect(()=>{
    if(!open)return;
    const links=()=>[...menu.current.querySelectorAll('[role=menuitem]:not(:disabled)')];
    // При касании не переносим фокус с триггера на первую строку.
    if(document.documentElement.hasAttribute('data-keyboard'))links()[0]?.focus({preventScroll:true});
    function outside(e){
      if(!e.composedPath().includes(root.current))dismiss(false);
    }
    function key(e){
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();dismiss(true);return;}
      const list=links(),i=list.indexOf(document.activeElement);
      const at=i<0&&e.key==='ArrowUp'?list.length-1:menuIndex(e.key,i,list.length);
      if(at===undefined)return;
      e.preventDefault();
      list[at]?.focus({preventScroll:true});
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
      className={triggerClass} aria-expanded={open} onClick={()=>setOpen(!open)}><Glyph name="menu-dots" size={24}/></button>
    {open&&<div ref={menu} role="menu" className="menu-list" aria-label={label}>
      {entries.map(item=><MenuItem key={item.label} item={item} select={()=>dismiss(true)}/>)}
    </div>}
  </div>;
}
function MenuItem({item,select}){
  const icon=item.icon&&<Glyph name={item.icon} size={24}/>;
  // Ссылка остаётся в DOM до штатного перехода, включая открытие в новой вкладке.
  if(item.href)return <a role="menuitem" className="menu-item" href={item.href}>{icon}{item.label}</a>;
  return <button role="menuitem" className="menu-item" data-danger={item.danger||undefined}
    type="button" disabled={item.disabled} onClick={e=>{item.onClick?.(e);select();}}>
    {icon}{item.label}
  </button>;
}

const symbols={'Создано':'✅','Показ прекращён':'✅','Профиль обновлён':'✅','Почта сохранена':'✅','Профиль создан':'👋',
  'Встреча недоступна':'🔗','Встреча скрыта':'🙈','Встреча снова в ленте':'👀','Черновик до перезагрузки':'📝'};
export function Notification({message,emoji,onDismiss,action,duration=3000}){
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
      // При открытой клавиатуре сообщение временно занимает место иллюстрации.
      // Поле и ссылка остаются на своих местах и доступны для нажатия.
      const login=side?.querySelector('.profile-fields[data-login]');
      const link=login?.querySelector('a')?.getBoundingClientRect();
      const icon=login?.querySelector('.login-illustration')?.getBoundingClientRect();
      const compact=link&&icon&&!action&&innerHeight-pos.bottom-node.offsetHeight<link.bottom+20;
      node.toggleAttribute('data-over-mail',!!compact);
      if(compact)node.style.setProperty('--mail-center',icon.top+icon.height/2+'px');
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
    data-tone={noticeTone(message,icon)}>
    <span aria-hidden="true"><FluentEmoji symbol={icon}/></span><span>{message}</span>
    {action&&<button type="button" onClick={action.onClick}>{action.label}</button>}
  </div>,document.body);
}
