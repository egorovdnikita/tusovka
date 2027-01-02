import {createElement, useLayoutEffect, useRef, createPortal} from '../vendor/ui.js';
import {limit, compact, RoundButton} from './ui.jsx';

// Для шторок и окон поверх ленты обход клавишей Tab одинаковый.
export function cycleFocus(body,e){
  const all=[...body.querySelectorAll('button,a[href],input,textarea,select,[tabindex]')]
    .filter(el=>el.tabIndex>=0&&!el.matches(':disabled')&&!el.closest('[inert]')&&el.getClientRects().length&&getComputedStyle(el).visibility==='visible');
  const first=all[0],last=all[all.length-1];
  if(!first){e.preventDefault();body.focus({preventScroll:true});return;}
  const active=document.activeElement;
  if(!body.contains(active)||active===body||active===(e.shiftKey?first:last)){
    e.preventDefault();(e.shiftKey?last:first).focus();
  }
}

export function BottomSheet({label,close,children,centered=false,busy=false,hideClose=false}) {
  const locked=useRef(false),dismiss=useRef(close);
  locked.current=busy;
  dismiss.current=close;
  const dialog=useRef(),sheet=useRef(),start=useRef(),leaving=useRef(false);
  const motion=useRef(),shade=useRef(),fade=useRef();
  const desktop=useRef(centered),step=useRef(label);
  const visible={opacity:1,transform:'none'};
  function hidden() {
    return desktop.current?{opacity:0,transform:'translateY(6px) scale(.985)'}
      :{opacity:1,transform:'translate3d(0,'+hiddenOffset(sheet.current)+'px,0)'};
  }
  function freeze() {
    // При быстром Escape и касании продолжаем именно с видимого кадра.
    const el=sheet.current,overlay=shade.current;
    const {transform,opacity}=getComputedStyle(el);
    const alpha=getComputedStyle(overlay).opacity;
    motion.current?.cancel();motion.current=null;
    fade.current?.cancel();fade.current=null;
    Object.assign(el.style,{transform,opacity});
    overlay.style.opacity=alpha;
    return transform==='none'?0:new DOMMatrixReadOnly(transform).m42;
  }
  function animate(open,duration,finish) {
    const el=sheet.current,overlay=shade.current;
    const from={transform:el.style.transform,opacity:el.style.opacity};
    const to=open?visible:hidden();
    const alpha=overlay.style.opacity;
    // Оставляем конечный кадр и после снятия эффекта до удаления окна.
    Object.assign(el.style,to);
    overlay.style.opacity=open?'1':'0';
    if(!el.animate || matchMedia('(prefers-reduced-motion: reduce)').matches){
      finish?.();return;
    }
    const easing=open?'cubic-bezier(.22,.72,.16,1)':'cubic-bezier(.36,0,.72,.48)';
    const animation=el.animate([from,to],{duration,easing,fill:'both'});
    motion.current=animation;
    fade.current=overlay.animate([{opacity:alpha},{opacity:overlay.style.opacity}],{duration,easing:'ease-out',fill:'both'});
    animation.onfinish=()=>{
      if(!el.isConnected || motion.current!==animation)return;
      animation.cancel();motion.current=null;
      fade.current?.cancel();fade.current=null;
      finish?.();
    };
  }
  function hiddenOffset(body){
    // Вместе с карточкой за пределы видимой области уходит и безопасный отступ снизу.
    return body.offsetHeight+parseFloat(getComputedStyle(body.parentElement).paddingBottom);
  }
  function exit(after) {
    if(!after&&locked.current)return;
    after??=dismiss.current;
    if(leaving.current)return;
    leaving.current=true;
    const offset=freeze();
    const remaining=desktop.current?Number(sheet.current.style.opacity):1-offset/hiddenOffset(sheet.current);
    const duration=limit(remaining,0,1)*(desktop.current?150:235);
    sheet.current.inert=true;
    animate(false,duration,after);
  }
  function begin(y,type) {
    if(locked.current || desktop.current || leaving.current || start.current)return;
    start.current={y,type,time:performance.now()};
  }
  function pull(y){
    const data=start.current;
    if(!data || leaving.current)return;
    if(data.offset===undefined)data.offset=freeze();
    const value=Math.max(0,y-data.y+data.offset);
    sheet.current.style.transform='translate3d(0,'+value+'px,0)';
    shade.current.style.opacity=String(limit(1-value/sheet.current.offsetHeight,0,1));
  }
  function end(y,cancelled=false) {
    if(!start.current)return;
    const {y:origin,time,offset}=start.current;
    start.current=null;
    if(offset===undefined || leaving.current)return;
    const delta=y-origin;
    if(!cancelled && !locked.current && (delta>Math.min(105,sheet.current.offsetHeight*.22) || delta>38 && delta/(performance.now()-time)>.56)){
      exit();return;
    }
    freeze();
    animate(true,220);
  }
  useLayoutEffect(()=>{
    if(desktop.current===centered)return;
    desktop.current=centered;
    start.current=null;
    // При пересечении брейкпоинта свайп больше не относится к новой раскладке.
    if(leaving.current){motion.current?.finish();return;}
    freeze();
    Object.assign(sheet.current.style,visible);
    shade.current.style.opacity='1';
  },[centered]);
  useLayoutEffect(()=>{
    if(step.current===label||leaving.current)return;
    step.current=label;
    const body=sheet.current,content=body.querySelector(':scope > section');
    if(!dialog.current.inert&&!body.contains(document.activeElement)){
      body.scrollTop=0;
      body.focus({preventScroll:true});
    }
    if(!content?.animate || matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    // Меняется только содержимое. Нативное поле и его фокус сохраняются.
    const effect=content.animate([{opacity:.48},{opacity:1}],{duration:145,easing:'ease-out'});
    return ()=>effect.cancel();
  },[label]);
  useLayoutEffect(()=>{
    const node=dialog.current,body=sheet.current,prior=document.activeElement;
    // Обе панели рисуются над приложением. Смена высоты панелей браузера
    // во время жеста не должна влиять на начало и конец траектории.
    const layers=document.querySelectorAll('.sheet-layer');
    const underneath=layers[layers.length-2];
    const background=underneath || document.getElementById('root');
    background.inert=true;
    const viewport=window.visualViewport;
    let timer;
    function measure(){
      const height=viewport && viewport.scale===1 ? viewport.height : window.innerHeight;
      node.style.setProperty('--sheet-height',Math.round(height)+'px');
    }
    function settle(){
      clearTimeout(timer);
      timer=setTimeout(()=>{
        if(leaving.current)return;
        if(start.current || motion.current){settle();return;}
        node.classList.add('settled');
        measure();
      },120);
    }
    measure();
    window.addEventListener('resize',settle);
    viewport?.addEventListener('resize',settle);
    function keyboard(e){
      if(node.inert || e.defaultPrevented)return;
      if(e.key==='Escape'){e.preventDefault();exit();return;}
      if(e.key!=='Tab')return;
      if(leaving.current){e.preventDefault();return;}
      cycleFocus(body,e);
    }
    window.addEventListener('keydown',keyboard);
    if(!body.contains(prior))body.focus({preventScroll:true});
    Object.assign(body.style,hidden());
    shade.current.style.opacity='0';
    animate(true,desktop.current?185:body.offsetHeight>550?335:290);
    const preference=matchMedia('(prefers-reduced-motion: reduce)');
    const settleMotion=()=>{if(preference.matches)motion.current?.finish();};
    preference.addEventListener('change',settleMotion);
    function touchStart(e) {
      if(e.target.closest('.sheet-layer')!==node || e.target.closest('button,a,input,textarea,select,.sheet-grip,.options,.emoji-grid') || e.touches.length!==1)return;
      if(body.querySelector('#side,.report,.studio,.tool-sheet')?.scrollTop<=0)begin(e.touches[0].clientY,'touch');
    }
    function touchMove(e){
      if(start.current?.type!=='touch' || e.target.closest('.sheet-layer')!==node)return;
      const dy=e.touches[0].clientY-start.current.y;
      if(e.touches.length!==1 || (dy<0 && start.current.offset===undefined)){end(0,true);return;}
      if(!e.cancelable)return;
      e.preventDefault();
      pull(e.touches[0].clientY);
    }
    const touchEnd=e=>{if(e.target.closest('.sheet-layer')===node && start.current?.type==='touch')end(e.changedTouches[0].clientY,e.type==='touchcancel');};
    body.addEventListener('touchstart',touchStart,{passive:true});
    body.addEventListener('touchmove',touchMove,{passive:false});
    body.addEventListener('touchend',touchEnd);
    body.addEventListener('touchcancel',touchEnd);
    return ()=>{
      preference.removeEventListener('change',settleMotion);
      fade.current?.cancel();
      motion.current?.cancel();
      body.removeEventListener('touchstart',touchStart);
      body.removeEventListener('touchmove',touchMove);
      body.removeEventListener('touchend',touchEnd);
      body.removeEventListener('touchcancel',touchEnd);
      clearTimeout(timer);
      window.removeEventListener('keydown',keyboard);
      window.removeEventListener('resize',settle);
      viewport?.removeEventListener('resize',settle);
      background.inert=false;
      if(prior?.isConnected)prior.focus({preventScroll:true});
    };
  },[]);
  return createPortal(<div ref={dialog} className="sheet-layer" data-centered={centered||undefined} role="dialog" aria-modal="true" aria-label={label}
    onClick={e=>{if(e.target===e.currentTarget || e.target===shade.current)exit();e.stopPropagation();}}>
    <div className="sheet-shade" aria-hidden="true" ref={shade}/>
    <div className="sheet-stage">
    <div ref={sheet} className="sheet-body" tabIndex={-1}>
      <div className="sheet-grip" aria-hidden="true" onPointerDown={e=>{
        if(!e.isPrimary || e.button!==0)return;
        e.currentTarget.setPointerCapture(e.pointerId);begin(e.clientY,'grip');
      }} onPointerMove={e=>{if(start.current?.type==='grip' && e.isPrimary)pull(e.clientY);}}
        onPointerUp={e=>end(e.clientY)} onPointerCancel={()=>end(0,true)}/>
      {!hideClose&&<RoundButton name="close" className="sheet-close" label="Закрыть" disabled={busy} onClick={()=>exit()}/>}
      {children(()=>exit(),exit)}
    </div>
    </div>
  </div>,document.body);
}
export function ToolSheet({label,close,children}) {
  return <BottomSheet hideClose label={label} centered={!compact.matches} close={close}>
    {(hide,exit)=><section className="tool-sheet">
      <div className="studio-head">
        <h3>{label}</h3>
        <RoundButton label="Закрыть окно" name="close" onClick={hide}/>
      </div>
      {children(hide,exit)}
    </section>}
  </BottomSheet>;
}
