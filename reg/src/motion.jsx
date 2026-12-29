import {useLayoutEffect,useRef} from '../vendor/ui.js';

// Координаты не зависят от текущей фазы перехода. Быстрое «Назад» отменяет
// только наш эффект, не затрагивая фокус, прокрутку и жесты шторки.
const reduce='(prefers-reduced-motion: reduce)';
export function usePageMotion({showLoader,open,route,mobile,topic,community,returning}){
  const previous=useRef();
  useLayoutEffect(()=>{
    const resized=()=>{
      if(previous.current)previous.current.left=document.getElementById('feed')?.offsetLeft;
    };
    window.addEventListener('resize',resized);
    return ()=>window.removeEventListener('resize',resized);
  },[]);
  useLayoutEffect(()=>{
    const last=previous.current;
    const feed=document.getElementById('feed');
    const side=document.getElementById('side');
    const current={open,route,mobile,topic,community,left:feed?.offsetLeft};
    previous.current=current;
    const back=returning.current;
    returning.current=false;
    const media=matchMedia(reduce);
    if(!feed||!last||last.left==null||last.mobile!==mobile||media.matches||!feed.animate)return;
    const playing=[];
    const move=(el,from,duration=210)=>{
      if(!el)return;
      playing.push(el.animate([from,{translate:'0 0',opacity:1}],{
        duration,easing:'cubic-bezier(.22,.72,.16,1)'
      }));
    };
    if(open!==last.open||route!==last.route){
      if(open&&side?.querySelector('input:focus,textarea:focus'))move(side,{opacity:.55,translate:'0 0'},155);
      else if(open)move(side,{opacity:.32,translate:mobile?(back?'-24px 0':'24px 0'):'0 12px'});
      else if(mobile)move(feed,{opacity:.6,translate:'-16px 0'},180);
      if(!mobile&&open!==last.open){
        const dx=last.left-current.left;
        if(dx){
          const from={translate:dx+'px 0'};
          move(feed,from,260);
          move(document.getElementById('dock'),from,260);
        }
      }
    }else if(!open&&(last.topic!==topic||last.community!==community)){
      move(feed.querySelector('#list,.empty-state'),{opacity:.48,translate:'0 6px'},165);
    }
    if(!playing.length)return;
    const cancel=()=>playing.forEach(effect=>effect.cancel());
    media.addEventListener('change',cancel);
    return ()=>{media.removeEventListener('change',cancel);cancel();};
  },[showLoader,open,route,mobile,topic,community]);
}
