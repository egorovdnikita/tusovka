import {createElement, useLayoutEffect, useRef, createPortal} from '../vendor/ui.js';
import {limit, compact, RoundButton} from './ui.jsx';

export function BottomSheet({label,close,children,centered=false,busy=false,hideClose=false}) {
  const locked=useRef(false),dismiss=useRef(close);
  locked.current=busy;
  dismiss.current=close;
  const dialog=useRef(),sheet=useRef(),start=useRef(),leaving=useRef(false);
  const motion=useRef(),shade=useRef(),firstFrame=useRef(),fade=useRef();
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  function freeze() {
    const el=sheet.current;
    cancelAnimationFrame(firstFrame.current);
    if(fade.current){
      const alpha=getComputedStyle(shade.current).opacity;
      fade.current.cancel();fade.current=null;
      shade.current.style.opacity=alpha;
    }
    const transform=getComputedStyle(el).transform;
    const offset=transform==='none'?0:new DOMMatrixReadOnly(transform).m42;
    motion.current?.cancel();
    el.style.transform='translate3d(0,'+offset+'px,0)';
    return offset;
  }
  function animate(from,to,ms,finish,opening=false) {
    const el=sheet.current;
    motion.current?.cancel();
    const transform=y=>'translate3d(0,'+y+'px,0)';
    if(reduced){el.style.transform=transform(to);finish?.();return;}
    // WebKit не должен рисовать конечное положение перед стартом анимации.
    const hidden={opacity:0,transform:'scale(.97)'},visible={opacity:1,transform:'none'};
    const frames=centered ? (opening?[hidden,visible]:[visible,hidden])
      : [{transform:transform(from)},{transform:transform(to)}];
    el.style.transform=frames[0].transform;
    const animation=el.animate(frames,{
      fill:'both',duration:centered?190:ms,easing:centered?'ease-out':opening?'cubic-bezier(.32,.06,.28,1)':to?'cubic-bezier(.36,0,.72,.48)':'cubic-bezier(.22,.72,.16,1)'
    });
    motion.current=animation;
    animation.onfinish=()=>{
      if(!el.isConnected || motion.current!==animation)return;
      el.style.transform=transform(to);
      animation.cancel();motion.current=null;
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
    const height=sheet.current.offsetHeight,offset=freeze();
    const duration=centered?190:limit(295*(1-offset/height),135,295);
    shade.current.style.transitionDuration=reduced?'0ms':duration+'ms';
    shade.current.style.opacity='0';
    animate(offset,hiddenOffset(sheet.current),duration,after);
  }
  function begin(y,type) {
    if(locked.current || centered || leaving.current || start.current)return;
    start.current={y,type,time:performance.now()};
  }
  function pull(y){
    const data=start.current;
    if(!data || leaving.current)return;
    if(data.offset===undefined)data.offset=freeze();
    const value=Math.max(0,y-data.y+data.offset);
    sheet.current.style.transform='translate3d(0,'+value+'px,0)';
    shade.current.style.transitionDuration='0ms';
    shade.current.style.opacity=String(limit(1-value/sheet.current.offsetHeight,0,1));
  }
  function end(y,cancelled=false) {
    if(!start.current)return;
    const {y:origin,time,offset}=start.current;
    start.current=null;
    if(offset===undefined || leaving.current)return;
    const delta=y-origin;
    if(!cancelled && (delta>Math.min(105,sheet.current.offsetHeight*.22) || delta>38 && delta/(performance.now()-time)>.56)){
      exit();return;
    }
    shade.current.style.transitionDuration='220ms';
    shade.current.style.opacity='1';
    animate(freeze(),0,300);
  }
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
      if(node.inert || e.defaultPrevented || leaving.current)return;
      if(e.key==='Escape'){e.preventDefault();exit();return;}
      if(e.key!=='Tab')return;
      const all=[...body.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),textarea:not([disabled]),select:not([disabled])')].filter(el=>el.getClientRects().length);
      const first=all[0],last=all[all.length-1];
      if(!first)return;
      if(e.shiftKey && (document.activeElement===first || document.activeElement===body)){
        e.preventDefault();last.focus({preventScroll:true});
      }else if(!e.shiftKey && document.activeElement===last){
        e.preventDefault();first.focus({preventScroll:true});
      }
    }
    window.addEventListener('keydown',keyboard);
    body.focus({preventScroll:true});
    if(!reduced) {
      body.style.transform=centered?'scale(0)':'translate3d(0,'+hiddenOffset(body)+'px,0)';
      shade.current.style.opacity='0';
    }
    if(!reduced)firstFrame.current=requestAnimationFrame(()=>{
      firstFrame.current=requestAnimationFrame(()=>{
        if(leaving.current || !body.isConnected)return;
        const height=body.offsetHeight;
        animate(hiddenOffset(body),0,height>550?490:400,undefined,true);
        shade.current.style.transitionDuration='0ms';
        const overlay=shade.current;
        const intro=overlay.animate([{opacity:0},{opacity:1}],{duration:centered?190:345,easing:'ease-out',fill:'both'});
        fade.current=intro;
        intro.onfinish=()=>{
          if(fade.current!==intro)return;
          overlay.style.opacity='1';intro.cancel();fade.current=null;
        };
      });
    });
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
      cancelAnimationFrame(firstFrame.current);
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
