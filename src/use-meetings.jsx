import {api, staticDemo} from '../src/api.mjs';
import {useEffect, useRef, useState} from '../vendor/ui.js';

// Одна подписка на ленту. Ответы прежней сессии не меняют новую ленту.
export function useMeetings(){
  const [created,setCreated]=useState([]);
  // null — ждём ответ, пустая строка — запрос завершён без ошибки.
  const [status,setStatus]=useState(staticDemo?'':null);
  const watcher=useRef(null), generation=useRef(0);
  function reload(){watcher.current?.refresh();}
  useEffect(()=>{
    if(staticDemo)return;
    watcher.current=api.watch({
      onData(items){
        // Запоздалый список не должен вернуть старое фото после обновления по ID.
        setCreated(current=>{
          const known=new Map(current.map(item=>[item.id,item]));
          return items.map(item=>{
            const old=known.get(item.id);
            return old?.listed&&!old.mine&&!item.mine&&old.version>item.version?old:item;
          });
        });
        setStatus('');
      },
      onClear(offline){generation.current++;setCreated([]);setStatus(offline?'Нет сети. Ждём подключения.':null);},
      onError(error){setStatus(error.message);}
    });
    return ()=>watcher.current.stop();
  },[]);
  // Смена аккаунта закрывает прежние карточки даже при медленном ответе новой ленты.
  function resetViewer(){
    watcher.current?.invalidate();
    generation.current++;
    setCreated([]);
    setStatus(null);
    reload();
  }
  function accept(item,started){
    if(started!==generation.current)return reload();
    if(!watcher.current?.canShow())return;
    watcher.current.invalidate();
    setCreated(items=>items.some(i=>i.id===item.id)
      ?items.map(i=>i.id===item.id&&i.version<=item.version?item:i)
      :item.mine?[item,...items]:items);
    setStatus('');
  }
  function updateDetail(item){
    setCreated(list=>list.map(old=>old.id===item.id&&old.version<=item.version?item:old));
  }
  function forget(id){
    generation.current++;
    watcher.current?.invalidate();
    setCreated(list=>list.filter(item=>item.id!==id));
  }
  return {created,loading:status===null,status:status??'',reload,resetViewer,accept,updateDetail,forget,revision:()=>generation.current};
}
