import {FluentEmoji} from './fluent-emoji.jsx';
import {createElement,useRef,useState} from '../vendor/ui.js';
import {Button} from './product.jsx';
import {BottomSheet} from './sheets.jsx';
import {compact} from './ui.jsx';
import {api} from './api.mjs';
import {stopState} from './event-model.mjs';

const stopViews={
  confirm:{emoji:'🙈',title:'Прекратить показ?',action:'Прекратить'},
  offline:{emoji:'📡',title:'Нет ответа от сервера',action:'Повторить',
    caption:'Не удалось подтвердить остановку показа. Проверь подключение и повтори попытку.'},
  session:{emoji:'🔐',title:'Вход изменился',action:'Обновить',
    caption:'Обнови страницу и проверь, какой профиль открыт, прежде чем прекращать показ встречи.'},
  missing:{emoji:'🏁',title:'Встреча недоступна',action:'Обновить страницу',
    caption:'Встреча уже завершилась или её показ прекращён.'}
};

export function StopDialog({target,viewer,dismiss,done}){
  const [view,setView]=useState('confirm');
  const [busy,setBusy]=useState(false);
  const pending=useRef(false);
  const state=viewer===target.owner?view:'session';
  const {emoji,title,caption,action}=stopViews[state];
  async function stop(exit){
    if(pending.current)return;
    if(state==='session'||state==='missing'){
      location.reload();
      return;
    }
    pending.current=true;
    setBusy(true);
    try{
      await api.stop(target.owner,target.item.id);
      exit(()=>done(target));
    }catch(e){
      pending.current=false;
      setBusy(false);
      setView(stopState(e));
    }
  }
  return <BottomSheet label={title} close={dismiss} centered={!compact.matches} busy={busy}>
    {(hide,exit)=><section className="action-sheet stop-sheet">
      <div className="illustration" aria-hidden="true"><FluentEmoji symbol={emoji}/></div>
      <div className="sheet-copy">
        <h2 aria-live="polite">{title}</h2>
        <p>{caption||'«'+target.item.title+'» исчезнет из ленты. Ссылка и фото перестанут открываться. Вернуть встречу в ленту нельзя.'}</p>
      </div>
      <div className="sheet-actions">
        <Button family={state==='confirm'?'danger':'static'} fullWidth loading={busy} disabled={busy}
          onClick={()=>stop(exit)}>{action}</Button>
        <Button family="neutral" fullWidth disabled={busy} onClick={hide}>Отмена</Button>
      </div>
    </section>}
  </BottomSheet>;
}
