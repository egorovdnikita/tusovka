import {createElement,Fragment,useRef,useState} from '../vendor/ui.js';
import {BottomSheet} from './sheets.jsx';
import {Button,InlineAlert,RadioOption} from './product.jsx';
import {FluentEmoji} from './fluent-emoji.jsx';
import {compact} from './ui.jsx';
import {ended,timing} from './experience.mjs';
import {when} from './meetings.mjs';

export function ParticipationLimit({item,like,limit,close,now,notify}){
  const [chosen,choose]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const pending=useRef(false);
  const {meetings=[],daily,leaveOnly}=limit.choices||{};
  const distinct=limit.code==='distinctLimit';
  const dayFull=distinct||limit.code==='dayLimit';
  const options=meetings.filter(row=>!ended(row,now));
  const selected=options.find(row=>row.id===chosen);
  const replacing=!dayFull&&!leaveOnly&&options.length>0;
  const title=dayFull?'Лимит на сегодня':leaveOnly?'Слишком много встреч':daily?'Две встречи за день':'Заменить встречу?';
  const caption=distinct?'За день можно записаться на четыре разные встречи. Отказ и замена не обнуляют этот лимит. Вернуться на прежнюю встречу можно, если есть место. Новые будут доступны с полуночи по Якутску.':
    dayFull?'Завершённые встречи тоже учитываются. Присоединиться снова можно после полуночи по Якутску.':
    !options.length?'Список встреч изменился. Нажми «Я бы пошёл» ещё раз.':
    leaveOnly?'Можно участвовать в двух встречах одновременно. Выбери, от какой отказаться.':
    daily?'Встречи, завершённые сегодня, тоже учитываются. Какую встречу заменить?':
    'Освободи место для новой встречи.';
  async function confirm(exit){
    if(!selected||pending.current)return;
    pending.current=true;
    setBusy(true);
    setError('');
    try{
      // Старые профили могут уже превышать лимит. Ничего не снимаем автоматически.
      const saved=leaveOnly?await like({id:selected.id,liked:true}):await like(item,selected.id);
      if(saved&&leaveOnly)exit(()=>{close();notify('Участие отменено');});
    }catch(e){
      if(['staleInterest','distinctLimit','dayLimit','activeLimit','missing','account','profile'].includes(e.code)){
        exit(()=>{close();notify(e.message);});
        return;
      }
      setError(e.message);
    }finally{
      pending.current=false;
      setBusy(false);
    }
  }
  return <BottomSheet label={title} close={close} centered={!compact.matches} busy={busy}>
    {(hide,exit)=><section className="action-sheet participation-limit" data-replace={replacing||undefined}>
      <div className="illustration"><FluentEmoji symbol={dayFull?'⏳':replacing?'🗓️':'📅'}/></div>
      <div className="sheet-copy"><h2>{title}</h2><p>{caption}</p></div>
      {options.length?<Fragment>
        <fieldset aria-label="От какой встречи отказаться">
          {options.map(row=><RadioOption name="replace" key={row.id} selected={chosen===row.id} busy={busy}
            choose={()=>{choose(row.id);setError('');}}>
            <div>{row.title||'Скрытая встреча'}{replacing?
              ' · '+timing(row,now).replace(/^Сегодня, /,'').replace(/^Через /,'через '):
              <small>{when(row,false,now)}</small>}</div>
          </RadioOption>)}
        </fieldset>
        <InlineAlert>{error}</InlineAlert>
        <div className="sheet-actions">
          <Button fullWidth loading={busy} disabled={!selected||busy} onClick={()=>confirm(exit)}>
            {leaveOnly?'Отказаться от участия':'Заменить'}
          </Button>
          <Button family="neutral" fullWidth onClick={hide} disabled={busy}>Отмена</Button>
        </div>
      </Fragment>:<Button fullWidth onClick={hide}>Понятно</Button>}
    </section>}
  </BottomSheet>;
}
