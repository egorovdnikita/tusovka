import {useLayoutEffect,useRef} from '../vendor/ui.js';

const reduce='(prefers-reduced-motion: reduce)';
const easing='cubic-bezier(.22,.72,.16,1)';

export function usePageMotion({showLoader,open,route,mobile,topic,community,returning}){
  const previous=useRef(),enter=useRef(),filter=useRef(),exit=useRef();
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
      enter.current?.cancel();
      filter.current?.cancel();
      exit.current?.effect.finish();
    }
    media.addEventListener('change',reset);
    return ()=>{
      media.removeEventListener('change',reset);
      stopExit();
      reset();
    };
  },[]);
  useLayoutEffect(()=>{
    const feed=document.getElementById('feed'),side=document.getElementById('side');
    const last=previous.current;
    previous.current={open,route,mobile,topic,community};
    const back=returning.current;
    returning.current=false;
    if(!last||last.route!==route||last.open!==open||showLoader)stopExit();
    if(!feed||!last||last.mobile!==mobile||matchMedia(reduce).matches||!feed.animate)return;
    if(open!==last.open||route!==last.route){
      enter.current?.cancel();
      // Аватар остаётся на месте при переходе от просмотра к правке и обратно.
      const sameProfile=!mobile&&side?.dataset.page==='#mine'&&last.route.startsWith('profile/');
      if(open&&side&&!exit.current&&!sameProfile){
        const focused=side.querySelector('input:focus,textarea:focus');
        const first=!mobile&&!last.open;
        const shift=focused?'0 0':mobile?(back?'-16px 0':'16px 0'):first?'0 12px':'0 6px';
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

  // Только явное закрытие окна. При выходе из аккаунта,
  // истечении доступа и навигации браузера содержимое исчезает сразу.
  return function dismiss(done){
    if(exit.current)return;
    const side=document.getElementById('side');
    if(!side?.animate||matchMedia(reduce).matches||side.querySelector('input:focus,textarea:focus'))return done();
    const {opacity,translate}=getComputedStyle(side);
    if(Number(opacity)<.1)return done();
    const url=location.href;
    const effect=side.animate([{opacity,translate},{opacity:0,translate:mobile?'12px 0':'0 8px'}],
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
