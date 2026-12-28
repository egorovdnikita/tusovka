import {useLayoutEffect} from '../vendor/ui.js';

// Всплывающие окна живут в порталах за пределами основного дерева.
const areas='#side,.creation-fields,.options,.profile-settings,.emoji-grid,.tool-sheet,.studio,.sheet-body>.report,.face-options,#filters,textarea';
function update(area){
  const horizontal=area.matches('#filters,.face-options');
  const start=horizontal?area.scrollLeft:area.scrollTop;
  const end=horizontal?area.scrollWidth-area.clientWidth:area.scrollHeight-area.clientHeight;
  area.toggleAttribute('data-before',start>1);
  area.toggleAttribute('data-after',end-start>1);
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
    // Обновление времени и счётчиков меняет текст, но не набор областей.
    const changes=new MutationObserver(records=>{
      if(records.some(record=>[...record.addedNodes,...record.removedNodes].some(node=>node.nodeType===1)))sync();
    });
    changes.observe(document.body,{subtree:true,childList:true});
    document.addEventListener('scroll',changed,true);
    document.addEventListener('input',changed,true);
    sync();
    return ()=>{
      changes.disconnect();
      resize.disconnect();
      document.removeEventListener('scroll',changed,true);
      document.removeEventListener('input',changed,true);
    };
  },[]);
}
