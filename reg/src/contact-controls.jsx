import {createElement,useLayoutEffect,useRef,useState} from '../vendor/ui.js';
import {BottomSheet} from './sheets.jsx';
import {Button,InlineAlert} from './product.jsx';
import {FluentEmoji} from './fluent-emoji.jsx';
import {compact} from './ui.jsx';
import {api} from './api.mjs';
import {TelegramCheck} from './phone.jsx';
import {validBinding} from './contact-fields.mjs';

// Переключатель встречи и ограничение для человека — независимые разрешения.
export function ContactConfirmation({id,profileId,person,account,share=false,visibilityVersion,close,done}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [stale,setStale]=useState(false),[binding,setBinding]=useState(null);
  const alive=useRef(false),sending=useRef(false);
  const member=person?.blockId;
  const restore=person?.blocked===true;
  const username=account?.contacts?.telegram||binding?.telegram;
  const title=person?(restore?'Вернуть доступ?':'Закрыть доступ?'):
    share?'Показать Telegram?':'Скрыть контакты?';
  const action=person?(restore?'Вернуть доступ':'Закрыть'):share?'Показать':'Скрыть';
  useLayoutEffect(()=>{
    alive.current=true;
    return ()=>{alive.current=false;};
  },[]);
  if(share&&!username)return <TelegramCheck owner={profileId} close={close} done={setBinding}/>;
  async function confirm(exit){
    if(!alive.current||sending.current||!id||!profileId||person&&!member)return;
    if(binding&&!validBinding(binding)){setBinding(null);return;}
    sending.current=true;
    setBusy(true);
    setError('');
    try{
      let result;
      if(person)result=await (restore?api.unblockContacts:api.blockContacts)(id,profileId,member);
      else if(share)result=await api.showContacts(id,profileId,visibilityVersion,username,account.contacts?.revision,binding?.proof);
      else result=await api.revokeContacts(id,profileId);
      const expected=person?(restore?'unblocked':'blocked'):share?'shared':'revoked';
      if(result?.[expected]!==true)throw Error('Не удалось подтвердить действие.');
      if(alive.current)exit(()=>{if(alive.current)done();});
    }catch(e){
      if(!alive.current)return;
      sending.current=false;
      setBusy(false);
      if(binding&&e.code==='telegramExpired'){setBinding(null);return;}
      const changed=[401,403,404,409,422].includes(e.status);
      setStale(changed);
      setError(changed?e.status===401||e.code==='account'?'Проверь, в какой профиль ты вошёл.':
        'Доступ или состав участников изменился. Обнови страницу.':e.message||'Не удалось изменить доступ.');
    }
  }
  const name=person?.name||'Участник';
  return <BottomSheet label={title} close={close} centered={!compact.matches} busy={busy}>
    {(hide,exit)=><section className="action-sheet telegram-check">
      <div className="illustration" aria-hidden="true"><FluentEmoji symbol={share?'📲':'🔐'}/></div>
      <div className="sheet-copy">
        <h2>{title}</h2>
        {person?<p>{restore?name+' снова сможет видеть твой профиль, список участников, детали адреса и разрешённые контакты на всех твоих встречах, куда запишется. Скрытые контакты останутся скрыты.':
          name+' больше не увидит твой профиль, список участников, контакты и детали адреса на всех твоих встречах. Запись на встречу сохранится.'}</p>:
          share?<p>Разрешаю показать @{username} участникам этой встречи. Они смогут скопировать имя. Блокировки сохранятся. <a href="/requisites.html#contacts" target="_blank" rel="noopener noreferrer">Условия</a></p>:
          <p>Участники этой встречи больше не увидят твой Telegram. {username?'В профиле он останется.':'Чтобы вернуть показ, нужно будет снова подтвердить Telegram.'}</p>}
        <InlineAlert>{error}</InlineAlert>
      </div>
      <div className="sheet-actions">
        {stale?<Button fullWidth onClick={()=>location.reload()}>Обновить</Button>:
          <Button family={restore||share?'static':'danger'} fullWidth loading={busy} onClick={()=>confirm(exit)}>{action}</Button>}
        <Button family="neutral" fullWidth disabled={busy} onClick={hide}>Отмена</Button>
      </div>
    </section>}
  </BottomSheet>;
}
