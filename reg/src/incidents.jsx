import {createElement,Fragment,useLayoutEffect,useRef,useState} from '../vendor/ui.js';
import {Button} from './product.jsx';

const kinds={photos:'Фото и обложки',contacts:'Контакты (архив)',account:'Чужой доступ к аккаунту',exposure:'Раскрытие данных',other:'Другое'};
const signals={denied:'Отказы в доступе к данным',moderation:'Отказы в доступе к модерации',
  throttle:'Превышение лимитов',images:'Выдача изображений',lists:'Просмотр списков участников',contacts:'Выдача контактов'};
const causes={access:'Ошибка прав доступа',config:'Настройки сервиса',account:'Доступ к аккаунту',external:'Внешний сервис',mistake:'Ошибка пользователя',unknown:'Причина не установлена'};
const measures={blocked:'Доступ ограничен',fixed:'Ошибка исправлена',sessions:'Сеансы отозваны',removed:'Материал удалён',contained:'Источник устранён',notNeeded:'Меры не требуются'};
const commands={register:'Зарегистрировать',review:'Отметить проверенным',freeze:'Приостановить выдачу',resume:'Снять ограничение',
  confirm:'Нужно уведомить РКН',dismiss:'Не подтвердилось',exempt:'Уведомление не требуется',
  initial:'Записать первичную подачу',final:'Записать подачу результатов',close:'Завершить разбор'};
const stages={check:'Требует проверки',notify:'Ожидает первичной подачи',initial:'Идёт расследование',final:'Результаты поданы',
  dismiss:'Не подтвердилось',exempt:'Уведомление не требуется',close:'Разбор завершён'};
const events={...stages,register:'Зарегистрировано',registerFrozen:'Зарегистрировано с остановкой выдачи',
  confirm:'Решено уведомить РКН',freeze:'Выдача приостановлена',resume:'Ограничение снято',initial:'Первичная подача отмечена'};
const format=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Yakutsk'});
const stamp=s=>format.format(s*1000);
const local=s=>new Date((s+32400)*1000).toISOString().slice(0,16);
const warning='На всём сайте временно прекратится показ публичных подписей и закрытых деталей встреч. Уже полученные копии останутся у пользователей.';
const instructions={
  register:'Укажи фактическое время выявления. Сроки считаются с него, даже если запись создана позже.',
  review:'Сначала разберись в причине и при необходимости зарегистрируй инцидент. Сигнал останется в архиве до очистки.',
  freeze:warning,resume:'Сначала проверь устранение причины. Выдача возобновится по обычным правилам, если нет других ограничений.',
  confirm:'Подтверди, что установлена неправомерная или случайная передача либо доступ к персональным данным с нарушением прав людей. Сайт только отслеживает сроки. Оба уведомления подай отдельно.',
  initial:'Укажи время фактической подачи по квитанции. Эта запись ничего не отправляет.',
  final:'Укажи время передачи результатов расследования по квитанции. Эта запись ничего не отправляет.',
  close:'Проверь принятые меры. Сохрани подтверждения в закрытом деле до завершения разбора.',
  exempt:'Зафиксируй в закрытом деле, почему нет оснований для уведомления по ч. 3.1 ст. 21. Проверь другие обязанности отдельно.',
  dismiss:'Заверши проверку, если сведения об инциденте не подтвердились.'
};
function TimeLimit({label,at,sent,now}){
  const late=(sent||now)>at;
  return <div className="case-deadline" data-late={late||undefined}>
    {label} · {sent?'Подано '+stamp(sent)+(late?' после срока':''):late?'Срок истёк '+stamp(at):'до '+stamp(at)}
  </div>;
}

function Incident({row,now,choose,saving}){
  const open=!row.closed;
  const actions={check:['confirm',...(!row.frozen?['dismiss','exempt']:[])],notify:['initial'],initial:['final'],final:row.frozen?[]:['close']};
  return <article className="case-card">
    <div className="case-meta"><span>Инцидент №{row.id}</span><span>{stages[row.stage]}</span></div>
    <h3>{kinds[row.kind]}</h3><p>Выявлено · {stamp(row.detected)}</p>
    {row.stage==='check'&&<p>Проверь сразу. Сроки ниже применяются, если есть основания для уведомления.</p>}
    {!['dismiss','exempt'].includes(row.stage)&&<>
      <TimeLimit label="Первичное · 24 ч" at={row.detected+86400} sent={row.first_sent} now={now}/>
      <TimeLimit label="Результаты · 72 ч" at={row.detected+259200} sent={row.final_sent} now={now}/>
    </>}
    {!!row.frozen&&<strong>Выдача приостановлена по этому делу</strong>}
    <details><summary>История действий</summary>
      {row.steps.map((step,i)=><div className="case-step" key={i}>
        <b>{events[step.action]}</b><time>{stamp(step.happened)}</time>
        {step.cause&&<p>{causes[step.cause]} · {measures[step.measure]}</p>}
      </div>)}
    </details>
    {open&&<div className="case-actions">
      {[row.frozen?'resume':'freeze',...actions[row.stage]].map(decision=>
        <Button key={decision} family="neutral" size="s" className={'soft-pill'+(['freeze','resume'].includes(decision)?' caution':'')}
          disabled={saving} onClick={()=>choose({decision,row})}>{commands[decision]}</Button>)}
    </div>}
  </article>;
}

export function Incidents({data,archive,toggle,signalOffset,move,choose,saving}){
  return <>
    <div className="case-tools incident-tabs">
      <button disabled={saving} type="button" aria-pressed={!archive} onClick={()=>toggle(false)}>В работе</button>
      <button disabled={saving} type="button" aria-pressed={archive} onClick={()=>toggle(true)}>Архив</button>
    </div>
    {!archive&&<Button disabled={saving} family="neutral" onClick={()=>choose({decision:'register'})}>Новый инцидент</Button>}
    <h3>{archive?'Завершённые дела':'Открытые дела'}</h3>
    {!data.items.length&&<p role="status">{archive?'Нет завершённых дел':'Нет открытых инцидентов'}</p>}
    {data.items.map(row=><Incident key={row.id} {...{row,choose,saving}} now={data.now}/>)}
    <h3>{archive?'Проверенные сигналы':'Сигналы для проверки'}</h3>
    <div className="case-intro"><p>Счётчики за 5 минут по всему сайту. Всплеск может быть связан с обычной активностью. Проверь обстоятельства до принятия решения.</p></div>
    {!data.signals.length&&<p>Нет сигналов</p>}
    {data.signals.map(row=><article className="case-card" key={row.kind+row.slot}>
      <div className="case-meta"><span>С {stamp(row.slot)}</span><span>Порог · {row.threshold}</span></div>
      <h3>{signals[row.kind]} · {row.hits}</h3>
      {archive?<p>Проверено · {stamp(row.reviewed)}</p>:row.slot+300>data.now?<p>Подсчёт продолжается</p>:
        <Button disabled={saving} family="neutral" size="s" onClick={()=>choose({decision:'review',row})}>{commands.review}</Button>}
    </article>)}
    {(signalOffset>0||!!data.moreSignals)&&<div className="case-tools">
      {signalOffset>0&&<button disabled={saving} onClick={()=>move(signalOffset-10)}>Предыдущие сигналы</button>}
      {!!data.moreSignals&&<button disabled={saving} onClick={()=>move(data.moreSignals)}>Ещё сигналы</button>}
    </div>}
  </>;
}

function Select({title,name,options}){
  return <label className="case-field">{title}<select name={name} defaultValue="" required>
    <option value="" disabled>Выбери вариант</option>
    {Object.entries(options).map(([key,text])=><option value={key} key={key}>{text}</option>)}
  </select></label>;
}

export function IncidentDialog({decision,row,now,cancel,save,busy}){
  const ref=useRef(),[error,fail]=useState('');
  const register=decision==='register',review=decision==='review',sent=['initial','final'].includes(decision);
  const finish=['dismiss','exempt','close'].includes(decision);
  const [nonce]=useState(()=>register?crypto.randomUUID().replaceAll('-',''):null);
  useLayoutEffect(()=>{
    const dialog=ref.current;
    dialog.showModal();
    if(!sent&&!register)dialog.querySelector('button[type=button]')?.focus({preventScroll:true});
    return ()=>dialog.close();
  },[]);
  async function submit(e){
    e.preventDefault();
    if(busy)return;
    const form=new FormData(e.currentTarget);
    const date=()=>Date.parse(form.get('date')+':00+09:00')/1000;
    const fields=register?{kind:form.get('kind'),nonce,freeze:form.has('freeze'),detected:date()}:
      review?{slot:row.slot,kind:row.kind,hits:row.hits}:{id:row.id,version:row.version};
    if(sent)fields.sent=date();
    if(finish)Object.assign(fields,{cause:form.get('cause'),measure:form.get('measure')});
    fail('');
    try{await save({action:decision,...fields});}catch(e){fail(e.message);}
  }
  return <dialog ref={ref} className="stop-dialog case-dialog" aria-labelledby="incident-title"
    onCancel={e=>{e.preventDefault();if(!busy)cancel();}}>
    <form onSubmit={submit}>
      <h3 id="incident-title">{register?'Новый инцидент':review?signals[row.kind]:'Инцидент №'+row.id}</h3>
      <p>{instructions[decision]}</p>
      {register&&<Select title="Что затронуто" name="kind" options={kinds}/>}
      {(register||sent)&&<label className="case-field">{sent?'Подано':'Выявлено'} · Якутск
        <input type="datetime-local" name="date" required min={sent?local(row.first_sent||row.detected):undefined}
          defaultValue={register?local(now):''} max={local(now)}/></label>}
      {register&&<>
        <label className="incident-check"><input type="checkbox" name="freeze"/>Приостановить выдачу</label>
        <p>{warning}</p>
      </>}
      {finish&&<>
        <Select title="Причина" name="cause" options={causes}/>
        <Select title="Основная мера" name="measure" options={measures}/>
        <p>Карточка и история удалятся через 30 дней. Сохрани материалы отдельно по регламенту.</p>
      </>}
      {error&&<p role="alert" className="case-error">{error}</p>}
      <Button type="submit" family="neutral" disabled={busy}>{busy?'Сохраняем…':commands[decision]}</Button>
      <Button family="neutral" disabled={busy} onClick={cancel}>Отмена</Button>
    </form>
  </dialog>;
}
