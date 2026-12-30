import {createElement,useLayoutEffect,useRef,useState} from '../vendor/ui.js';
import {BottomSheet} from './sheets.jsx';
import {Button,InlineAlert} from './product.jsx';
import {FluentEmoji} from './fluent-emoji.jsx';
import {compact} from './ui.jsx';
import {api} from './api.mjs';

// Действие привязано к владельцу, встрече и подтверждённой строке, а не к её месту в списке.
export function ContactConfirmation({id,profileId,person,close,done}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [stale,setStale]=useState(false);
  const alive=useRef(false),sending=useRef(false);
  const member=person?.blockId;
  const title=person?'Закрыть доступ?':'Скрыть контакты?';
  useLayoutEffect(()=>{
    alive.current=true;
    return ()=>{alive.current=false;};
  },[]);
  async function confirm(exit){
    if(!alive.current||sending.current||!id||!profileId||person&&(!member||person.blocked))return;
    sending.current=true;
    setBusy(true);
    setError('');
    try{
      const result=person?await api.blockContacts(id,profileId,member):await api.revokeContacts(id,profileId);
      if((person?result?.blocked:result?.revoked)!==true)throw Error('Не удалось подтвердить действие.');
      if(alive.current)exit(()=>{if(alive.current)done(member);});
    }catch(e){
      if(!alive.current)return;
      sending.current=false;
      setBusy(false);
      const changed=[401,403,404,409].includes(e.status);
      setStale(changed);
      setError(changed?e.status===401||e.code==='account'?'Проверь, в какой профиль ты вошёл.':
        'Доступ или состав участников изменился. Обнови страницу.':e.message||'Не удалось закрыть доступ.');
    }
  }
  return <BottomSheet label={title} close={close} centered={!compact.matches} busy={busy}>
    {(hide,exit)=><section className="action-sheet">
      <div className="illustration" aria-hidden="true"><FluentEmoji symbol="🔐"/></div>
      <div className="sheet-copy">
        <h2>{title}</h2>
        <p>{person?'Участник «'+(person.name||'Без имени')+'» больше не увидит твои контакты и детали адреса на всех твоих встречах. Отменить блокировку на сайте нельзя.':
          'Участники этой встречи больше не смогут открыть твои контакты. В профиле они останутся без изменений.'}</p>
        <InlineAlert>{error}</InlineAlert>
      </div>
      <div className="sheet-actions">
        {stale?<Button fullWidth onClick={()=>location.reload()}>Обновить</Button>:
          <Button family="danger" fullWidth loading={busy} onClick={()=>confirm(exit)}>
            {person?'Закрыть':'Скрыть'}
          </Button>}
        <Button family="neutral" fullWidth disabled={busy} onClick={hide}>Отмена</Button>
      </div>
    </section>}
  </BottomSheet>;
}
