import {useEffect,useRef,useState} from '../vendor/ui.js';
import {api} from '../src/api.mjs';

// Вызывающий компонент привязан ключом к конкретной версии записи.
export function useBoardImage(item,kind){
  const root=useRef();
  const [source,setSource]=useState('');
  useEffect(()=>{
    let url;
    const controller=new AbortController();
    const observer=new IntersectionObserver(entries=>{
      if(!entries.some(entry=>entry.isIntersecting))return;
      observer.disconnect();
      api[kind](item,controller.signal).then(blob=>{
        if(controller.signal.aborted)return;
        url=URL.createObjectURL(blob);
        setSource(url);
      }).catch(()=>{if(!controller.signal.aborted)setSource(null);});
    });
    observer.observe(root.current);
    return ()=>{
      controller.abort();
      observer.disconnect();
      if(url)URL.revokeObjectURL(url);
    };
  },[]);
  return {root,source,failed:()=>setSource(null)};
}
