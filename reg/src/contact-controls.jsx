import {createElement,useLayoutEffect,useRef,useState} from '../vendor/ui.js';
import {BottomSheet} from './sheets.jsx';
import {Button,InlineAlert} from './product.jsx';
import {FluentEmoji} from './fluent-emoji.jsx';
import {compact} from './ui.jsx';
import {api} from './api.mjs';

export function ContactConfirmation({id,profileId,person,close,done}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [stale,setStale]=useState(false);
  const alive=useRef(false),sending=useRef(false);
  const member=person?.blockId;
  const restore=person?.blocked===true;
  const title=restore?'Вернуть доступ?':'Закрыть доступ?';
  const action=restore?'Вернуть доступ':'Закрыть';
  useLayoutEffect(()=>{
    alive.current=true;
    return ()=>{alive.current=false;};
  },[]);
  async function confirm(exit){
    if(!alive.current||sending.current||!id||!profileId||!member)return;
    sending.current=true;
    setBusy(true);
    setError('');
    try{
      const result=await (restore?api.unblockContacts:api.blockContacts)(id,profileId,member);
      const expected=restore?'unblocked':'blocked';
      if(result?.[expected]!==true)throw Error('Не удалось подтвердить действие.');
      if(alive.current)exit(()=>{if(alive.current)done();});
    }catch(e){
      if(!alive.current)return;
      sending.current=false;
      setBusy(false);
      const changed=[401,403,404,409,422].includes(e.status);
      setStale(changed);
      setError(changed?e.status===401||e.code==='account'?'Проверь, в какой профиль ты вошёл.':
        'Доступ или состав участников изменился. Обнови страницу.':e.message||'Не удалось изменить доступ.');
    }
  }
  const name=person?.name||'Участник';
  return <BottomSheet label={title} close={close} centered={!compact.matches} busy={busy}>
    {(hide,exit)=><section className="action-sheet">
      <div className="illustration" aria-hidden="true"><FluentEmoji symbol="🔐"/></div>
      <div className="sheet-copy">
        <h2>{title}</h2>
        <p>{restore?name+' снова увидит твой профиль, участников, детали адреса и ориентир на всех твоих встречах, куда запишется.':
          name+' больше не увидит твой профиль, участников, детали адреса и ориентир на всех твоих встречах. Запись сохранится.'}</p>
        <InlineAlert>{error}</InlineAlert>
      </div>
      <div className="sheet-actions">
        {stale?<Button fullWidth onClick={()=>location.reload()}>Обновить</Button>:
          <Button family={restore?'static':'danger'} fullWidth loading={busy} onClick={()=>confirm(exit)}>{action}</Button>}
        <Button family="neutral" fullWidth disabled={busy} onClick={hide}>Отмена</Button>
      </div>
    </section>}
  </BottomSheet>;
}
