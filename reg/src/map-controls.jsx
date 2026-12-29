import {createElement,useLayoutEffect,useRef,useState} from '../vendor/ui.js';
import {IconButton} from './product.jsx';
import {Glyph} from './person.jsx';
import {limit} from './ui.jsx';

const minScale=.014,maxScale=3.5;
const origin={x:0,y:0};
const arrows={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
const within=({lat,lng})=>({lat:limit(lat,61.77,62.275),lng:limit(lng,129.38,129.97)});
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);

function offset(e){
  const {left,top,width,height}=e.currentTarget.getBoundingClientRect();
  return {x:e.clientX-left-width/2,y:e.clientY-top-height/2};
}

function gesture(points){
  const [a,b]=points.values();
  if(!b)return a;
  return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,span:Math.max(1,distance(a,b))};
}

export function MapControls({initial,onMove,draw}){
  const canvas=useRef(),redraw=useRef(),tap=useRef();
  const points=useRef(new Map()).current;
  const view=useRef({...within(initial),scale:.57});
  const [scale,setScale]=useState(view.current.scale);
  const callbacks=useRef();
  callbacks.current={onMove,draw};

  // При увеличении место под курсором или между пальцами остаётся под ними.
  function move(from,to=origin,factor=1){
    const old=view.current;
    const next=limit(old.scale*factor,minScale,maxScale);
    const center=within({
      lat:old.lat-(from.y/old.scale-to.y/next)/111320,
      lng:old.lng+(from.x/old.scale-to.x/next)/52260
    });
    const moved=center.lat!==old.lat||center.lng!==old.lng;
    if(!moved&&old.scale===next)return;
    view.current={...center,scale:next};
    if(old.scale!==next)setScale(next);
    redraw.current();
    if(moved)callbacks.current.onMove(center);
  }
  const zoom=factor=>move(origin,origin,factor);
  function selectCenter(){
    const {lat,lng}=view.current;
    callbacks.current.onMove({lat,lng});
  }

  useLayoutEffect(()=>{
    const node=canvas.current;
    const ctx=node.getContext('2d');
    const theme=matchMedia('(prefers-color-scheme: dark)');
    let frame;
    function paint(){
      frame=null;
      const width=node.clientWidth,height=node.clientHeight,dpr=window.devicePixelRatio||1;
      if(!width||!height)return;
      const w=Math.round(width*dpr),h=Math.round(height*dpr);
      if(node.width!==w)node.width=w;
      if(node.height!==h)node.height=h;
      ctx.save();
      ctx.setTransform(dpr,0,0,dpr,0,0);
      ctx.clearRect(0,0,width,height);
      ctx.beginPath();
      callbacks.current.draw(ctx,{...view.current,width,height});
      ctx.restore();
    }
    const schedule=()=>{frame??=requestAnimationFrame(paint);};
    redraw.current=schedule;
    function wheel(e){
      e.preventDefault();
      const at=offset(e);
      const unit=e.deltaMode===1?16:e.deltaMode===2?node.clientHeight:1;
      move(at,at,Math.exp(-e.deltaY*unit*.002));
    }
    node.addEventListener('wheel',wheel,{passive:false});
    const observer=new ResizeObserver(schedule);
    observer.observe(node);
    window.addEventListener('resize',schedule);
    theme.addEventListener('change',schedule);
    return ()=>{
      cancelAnimationFrame(frame);
      observer.disconnect();
      node.removeEventListener('wheel',wheel);
      window.removeEventListener('resize',schedule);
      theme.removeEventListener('change',schedule);
    };
  },[]);
  useLayoutEffect(()=>{redraw.current();},[draw]);

  function start(e){
    if(e.button!==0||points.size>=2)return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const point=offset(e);
    tap.current=points.size?null:point;
    points.set(e.pointerId,point);
  }
  function drag(e){
    if(!points.has(e.pointerId))return;
    const point=offset(e);
    if(tap.current&&distance(tap.current,point)<5)return;
    tap.current=null;
    const before=gesture(points);
    points.set(e.pointerId,point);
    const after=gesture(points);
    move(before,after,points.size===2?after.span/before.span:1);
  }
  function end(e){
    if(!points.delete(e.pointerId))return;
    if(tap.current&&e.type==='pointerup'){
      const at=offset(e);
      if(at.x||at.y)move(at);
      else selectCenter();
    }
    tap.current=null;
  }
  function keyboard(e){
    if(e.altKey||e.ctrlKey||e.metaKey)return;
    const direction=arrows[e.key];
    if(direction){
      const step=e.shiftKey?8:48;
      move({x:direction[0]*step,y:direction[1]*step});
    }else if(e.key==='+'||e.key==='=')zoom(2);
    else if(e.key==='-')zoom(.5);
    else if(e.key==='Enter'||e.key===' ')selectCenter();
    else return;
    e.preventDefault();
  }
  return <div className="map-surface">
    <canvas ref={canvas} tabIndex={0} role="application" aria-label="Карта Якутска. Стрелки перемещают точку, плюс и минус меняют масштаб, Enter выбирает центр."
      onKeyDown={keyboard} onPointerDown={start} onPointerMove={drag}
      onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}/>
    <div className="map-zoom">
      <IconButton aria-label="Приблизить" disabled={scale>=maxScale} onClick={()=>zoom(2)} icon={<Glyph name="add" size={24}/>}/>
      <IconButton aria-label="Отдалить" disabled={scale<=minScale} onClick={()=>zoom(.5)} icon={
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 12H18" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>}/>
    </div>
  </div>;
}
