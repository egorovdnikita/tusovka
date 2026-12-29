import {scrollEdges} from './layout.mjs';
import {useLayoutEffect} from '../vendor/ui.js';

// Всплывающие окна живут в порталах за пределами основного дерева.
const fields='.quick-row input:is([type=text],:not([type])),.float-field .field-body input';
const rows='.choice-row,.face-options,.emoji-categories';
const areas='#page-scroll,#side,.form-scroll,.sheet-body,.school-scroll,.menu-list,.emoji-grid,.address-results,textarea,'+rows+','+fields;
function update(area){
  const horizontal=area.matches(rows)||area.matches(fields);
  const start=horizontal?area.scrollLeft:area.scrollTop;
  const end=horizontal?area.scrollWidth-area.clientWidth:area.scrollHeight-area.clientHeight;
  const {before,after}=scrollEdges(start,end);
  // В активном поле затеняем только дальний от каретки край. В середине
  // строки или при выделении оставляем весь текст полностью видимым.
  const editing=area.tagName==='INPUT'&&area===document.activeElement;
  area.toggleAttribute('data-before',before&&(!editing||area.selectionStart===area.value.length));
  area.toggleAttribute('data-after',after&&(!editing||area.selectionEnd===0));
}

export function useScrollEdges(){
  useLayoutEffect(()=>{
    let watched=new Set();
    const resize=new ResizeObserver(()=>watched.forEach(update));
    function sync(){
      watched=new Set(document.querySelectorAll(areas));
      resize.disconnect();
      for(const area of watched){
        resize.observe(area);
        for(const child of area.children)resize.observe(child);
        update(area);
      }
    }
    function changed({target}){
      if(watched.has(target))update(target);
    }
    // translate на время увеличивает scrollHeight, но не размер блока.
    // ResizeObserver не получает события, когда поле встаёт на место.
    function settled({target}){
      const area=target.closest?.('.form-scroll');
      if(watched.has(area))update(area);
    }
    function caretChanged(){
      const field=document.activeElement;
      if(field?.tagName==='INPUT'&&watched.has(field))update(field);
    }
    // Обновление времени и счётчиков меняет текст, но не набор областей.
    const changes=new MutationObserver(records=>{
      if(records.some(record=>[...record.addedNodes,...record.removedNodes].some(node=>node.nodeType===1)))sync();
    });
    changes.observe(document.body,{subtree:true,childList:true});
    const events=['scroll','input','focusin','focusout'];
    for(const name of events)document.addEventListener(name,changed,true);
    document.addEventListener('animationend',settled,true);
    document.addEventListener('animationcancel',settled,true);
    document.addEventListener('selectionchange',caretChanged);
    sync();
    return ()=>{
      changes.disconnect();
      resize.disconnect();
      for(const name of events)document.removeEventListener(name,changed,true);
      document.removeEventListener('animationend',settled,true);
      document.removeEventListener('animationcancel',settled,true);
      document.removeEventListener('selectionchange',caretChanged);
    };
  },[]);
}
