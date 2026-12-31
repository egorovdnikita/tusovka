import {useLayoutEffect} from '../vendor/ui.js';
import {viewportBox} from './layout.mjs';

// Редактор следует за видимой областью. Размер ленты за ним не меняется.
export function useViewport(){
  useLayoutEffect(()=>{
    const view=window.visualViewport;
    if(!view)return;
    const root=document.documentElement;
    let width=innerWidth,rest=innerHeight,frame;
    const set=(name,value)=>{
      if(value==null)root.style.removeProperty(name);
      else root.style.setProperty(name,value+'px');
    };
    function clear(){
      delete root.dataset.softKeyboard;
      for(const name of ['--view-top','--view-height','--view-bottom','--feed-height','--covered-height'])set(name,null);
    }
    function update(){
      frame=0;
      const active=document.activeElement;
      const typing=active?.matches('input:not([type=checkbox],[type=radio],[type=file],[readonly]),textarea,[contenteditable=true]');
      // При изменении высоты обычного окна ввод с физической клавиатуры
      // не должен создавать виртуальную область под экранной клавиатурой.
      if(width!==innerWidth||(matchMedia('(hover: hover) and (pointer: fine)').matches&&
          Math.abs(view.height-innerHeight)<1&&view.scale===1)){
        width=innerWidth;
        rest=innerHeight;
      }
      const box=viewportBox(view,innerHeight,rest);
      if(!box){clear();return;}
      if((!typing&&!box.keyboard)||innerHeight>rest)rest=innerHeight;
      if(!typing&&!box.bottom&&!box.top){
        rest=innerHeight;
        clear();
        return;
      }
      root.toggleAttribute('data-soft-keyboard',box.keyboard);
      set('--view-top',box.top);
      set('--view-height',box.height);
      set('--view-bottom',box.bottom);
      set('--feed-height',Math.max(rest,innerHeight));
      set('--covered-height',Math.max(0,rest-box.height));
      // Прокручиваем только вложенную форму и только если поле перекрыто.
      const scroll=typing&&active.closest('.form-scroll,.sheet-body');
      if(scroll){
        const field=active.getBoundingClientRect(),area=scroll.getBoundingClientRect();
        const top=area.top+(parseFloat(getComputedStyle(scroll).scrollPaddingTop)||0);
        const bottom=area.bottom-(box.keyboard&&scroll.closest('#form')?
          parseFloat(getComputedStyle(scroll).scrollPaddingBottom)||0:0);
        if(field.bottom>bottom)scroll.scrollTop+=field.bottom-bottom;
        else if(field.top<top)scroll.scrollTop-=top-field.top;
      }
    }
    function schedule(){
      if(!frame)frame=requestAnimationFrame(update);
    }
    const events=[[view,'resize'],[view,'scroll'],[window,'resize'],[document,'focusin'],[document,'focusout']];
    for(const [target,name] of events)target.addEventListener(name,schedule);
    update();
    return ()=>{
      cancelAnimationFrame(frame);
      for(const [target,name] of events)target.removeEventListener(name,schedule);
      clear();
    };
  },[]);
}
