import {useLayoutEffect,useRef} from '../vendor/ui.js';
import {columnShift} from './layout.mjs';

const reduce='(prefers-reduced-motion: reduce)';
const easing='cubic-bezier(.22,.72,.16,1)';

// У движения колонок, смены экрана и фильтра разные жизненные циклы.
// Например, ответ сервера не должен останавливать сдвиг всей ленты.
export function usePageMotion({showLoader,open,route,mobile,topic,community,returning}){
  const previous=useRef(),slide=useRef(),enter=useRef(),filter=useRef(),exit=useRef();
  function stopSlide(){
    slide.current?.forEach(effect=>effect.cancel());
    slide.current=null;
  }
  function stopExit(){
    if(!exit.current)return;
    const {effect,side}=exit.current;
    exit.current=null;
    effect.cancel();
    side.inert=false;
  }
  useLayoutEffect(()=>{
    const media=matchMedia(reduce);
    function reset(){
      stopSlide();
      enter.current?.cancel();
      filter.current?.cancel();
      exit.current?.effect.finish();
    }
    function resized(){
      if(previous.current)previous.current.left=document.getElementById('feed')?.offsetLeft;
      stopSlide();
    }
    window.addEventListener('resize',resized);
    media.addEventListener('change',reset);
    return ()=>{
      window.removeEventListener('resize',resized);
      media.removeEventListener('change',reset);
      stopExit();
      reset();
    };
  },[]);
  useLayoutEffect(()=>{
    const feed=document.getElementById('feed'),side=document.getElementById('side');
    const last=previous.current;
    const left=feed?.offsetLeft;
    previous.current={open,route,mobile,topic,community,left};
    const back=returning.current;
    returning.current=false;
    if(!last||last.route!==route||last.open!==open||showLoader)stopExit();
    if(!feed||!last||last.left==null||last.mobile!==mobile||matchMedia(reduce).matches||!feed.animate)return;
    if(!mobile&&open!==last.open){
      // Смещение ещё проигрывающегося кадра нужно учитывать при быстром развороте.
      const dx=columnShift(last.left,left,getComputedStyle(feed).translate);
      stopSlide();
      if(Math.abs(dx)>1){
        const duration=Math.min(270,125+Math.abs(dx)*.5);
        slide.current=[feed,document.getElementById('dock')].filter(Boolean).map(el=>
          el.animate([{translate:dx+'px 0'},{translate:'0 0'}],{duration,easing}));
      }
    }
    if(open!==last.open||route!==last.route){
      enter.current?.cancel();
      if(open&&side&&!exit.current){
        const focused=side.querySelector('input:focus,textarea:focus');
        const first=!mobile&&!last.open;
        const shift=focused?'0 0':mobile?(back?'-16px 0':'16px 0'):first?'20px 0':'0 6px';
        // Появление данных после проверки отдельно оформлено в .event-body.
        enter.current=side.animate([{opacity:0,translate:shift},{opacity:1,translate:'0 0'}],
          {duration:focused?155:205,delay:first?55:0,fill:'backwards',easing});
      }else if(!open&&mobile){
        enter.current=feed.animate([{opacity:.55,translate:'-12px 0'},{opacity:1,translate:'0 0'}],{duration:180,easing});
      }
    }
    if(last.topic!==topic||last.community!==community){
      filter.current?.cancel();
      filter.current=feed.querySelector('#list,.empty-state')?.animate([
        {opacity:.38,translate:'0 5px'},{opacity:1,translate:'0 0'}
      ],{duration:165,easing});
    }
  },[showLoader,open,route,mobile,topic,community]);

  // Только явное закрытие по кнопке или Escape. При выходе из аккаунта,
  // истечении доступа и навигации браузера содержимое исчезает сразу.
  return function dismiss(done){
    if(exit.current)return;
    const side=document.getElementById('side');
    if(!side?.animate||matchMedia(reduce).matches||side.querySelector('input:focus,textarea:focus'))return done();
    const {opacity,translate}=getComputedStyle(side);
    if(Number(opacity)<.1)return done();
    const url=location.href;
    const effect=side.animate([{opacity,translate},{opacity:0,translate:mobile?'12px 0':'8px 0'}],
      {duration:110*Number(opacity),easing:'ease-in',fill:'forwards'});
    side.inert=true;
    exit.current={effect,side};
    effect.onfinish=()=>{
      if(exit.current?.effect!==effect)return;
      if(location.href!==url){stopExit();return;}
      done();
    };
  };
}
