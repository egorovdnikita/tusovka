import {createElement,Fragment,useEffect,useLayoutEffect,useState,useRef} from '../vendor/ui.js';
import {api} from './api.mjs';
import {Button} from './product.jsx';

const kinds={access:'Доступ к данным',correct:'Исправление',erase:'Удаление',restrict:'Блокирование',
  withdraw:'Отзыв согласия',stop:'Прекращение обработки',publication:'Прекращение распространения',
  copyright:'Авторские права',other:'Другое обращение'};
const reasons={received:'Получено обращение',checking:'Проверка запроса',fulfilled:'Исполнено',partial:'Исполнено частично',
  refused:'Мотивированный отказ',withdrawn:'Заявитель отозвал запрос',investigation:'Идёт проверка',
  obligation:'Обязанность по закону',dispute:'Спор не завершён',finished:'Оснований для хранения больше нет',
  valid:'Нарушения нет',insufficient:'Недостаточно подтверждений',rules:'Нарушены правила',privacy:'Чужие данные',
  rights:'Нарушены права на материал',safety:'Угроза безопасности',minor:'Подтверждено, что организатору нет 18 лет',verified:'Подтверждено 18+',
  ended:'Показ завершён',correction:'Исправление даты',extension:'Обоснованное продление'};
const fields={keep:['valid','insufficient'],hide:['rules','privacy','rights','safety'],hold:['dispute','obligation','investigation'],
  reschedule:['correction','extension'],complete:['fulfilled','partial','refused','withdrawn']};
const actionNames={register:'Зарегистрировано',process:'В работе',reschedule:'Срок уточнён',complete:'Рассмотрено',
  release:'Очистка разрешена',hold:'Хранение продлено',keep:'Встречу оставили',hide:'Встречу сняли',
  underage:'Профиль ограничили',closed:'Жалобу закрыли',restoreAge:'Ограничение сняли'};
const commands={register:'Добавить обращение',process:'Взять в работу',reschedule:'Изменить срок',
  complete:'Завершить',release:'Разрешить очистку',hold:'Продлить хранение'};
const timeFormat=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Yakutsk'});
const stamp=s=>timeFormat.format(s*1000);
const inputDate=s=>new Date((s+32400)*1000).toISOString().slice(0,16);
const seconds=s=>Date.parse(s+':00+09:00')/1000;
const title=row=>(row.source==='report'?'Жалоба':'Обращение')+' №'+row.id;
const refOf=({id,source,version})=>({id,source,version});

export function Deadline({due,now,review=false}){
  const late=due<=now;
  return <div className="case-deadline" data-late={late||undefined}>
    {late?'Просрочено':review?'Пересмотреть до':'Срок до'} · <time>{stamp(due)}</time>
  </div>;
}

export function Basis({decision,value,change}){
  const options=fields[decision];
  if(!options)return null;
  return <label className="case-field">{decision==='complete'?'Результат':'Основание'}
    <select required value={value} onChange={e=>change(e.target.value)}>
      <option value="" disabled>Выберите вариант</option>
      {options.map(id=><option key={id} value={id}>{reasons[id]}</option>)}
    </select></label>;
}
export const basisLabel=value=>reasons[value]||'Основание не записано';

function Timeline({row,user}){
  const [state,set]=useState(null),[cursor,before]=useState(0);
  useEffect(()=>{
    const c=new AbortController();
    api.caseHistory(user.id,{...refOf(row),...(cursor?{before:cursor}:{})},c.signal)
      .then(data=>{if(!c.signal.aborted)set(prev=>({...data,items:[...(prev?.items||[]),...data.items]}));})
      .catch(e=>{if(!c.signal.aborted)set({error:e.message});});
    return ()=>c.abort();
  },[cursor]);
  return <>{!state?<p role="status">Загружаем…</p>:state.error?<p role="alert">{state.error}</p>:<>
    {state.items.map(s=><div className="case-step" key={s.seq}><b>{actionNames[s.action]}</b>
      <p>{basisLabel(s.basis)}</p><time>{stamp(s.happened)}</time>
      <p>{s.action==='release'?'Очистка не раньше':'Контроль'} · {stamp(s.due)}</p></div>)}
    {state.next?<Button family="neutral" disabled={cursor===state.next} onClick={()=>before(state.next)}>Раньше</Button>:
      row.source==='report'&&!state.items.some(s=>['hide','closed','underage','keep'].includes(s.action))&&
      <p>{actionNames[row.outcome]} · {stamp(row.closed)}. Старое решение без отдельного основания.</p>}
    <p>Получено · {stamp(row.received)}</p>
  </>}</>;
}

export function CaseCard({row,now,choose,saving}){
  const closed=row.closed!=null,release=row.state==='release';
  const options=closed?['hold',...(!release?['release']:[])]:[...(row.state==='register'?['process']:[]),'reschedule','complete'];
  return <article className="case-card">
    <div className="case-meta"><span>{title(row)}</span><time>{stamp(row.received)}</time></div>
    <h3>{row.source==='report'?row.kind:kinds[row.kind]}</h3>
    <p>{actionNames[row.state]}{row.basis&&row.state!=='register'?' · '+basisLabel(row.basis):''}</p>
    {release?<p>Очистка не раньше {stamp(row.due)}{row.source==='report'?' и только после окончания срока встречи и снятия остальных ограничений.':''}</p>:
      <Deadline due={row.due} now={now} review={closed}/>}
    <div className="case-actions">
      {['timeline',...options].map(decision=><Button key={decision} family="neutral" size="s"
        disabled={saving} className={'soft-pill'+(decision==='release'?' caution':'')}
        onClick={()=>choose({row,decision})}>{decision==='timeline'?'Действия':decision==='hold'&&release?'Отменить очистку':commands[decision]}</Button>)}
    </div>
  </article>;
}

export function CaseDialog({user,row,decision,busy,cancel,save,now}){
  const ref=useRef();
  const [kind,setKind]=useState(''),[basis,setBasis]=useState(''),[error,fail]=useState('');
  const [received,setReceived]=useState(inputDate(now));
  const [due,setDue]=useState(decision==='hold'?inputDate(now+7*86400):decision==='reschedule'?inputDate(row.due):'');
  const [nonce]=useState(()=>decision==='register'?crypto.randomUUID().replaceAll('-',''):null);
  const register=decision==='register',timeline=decision==='timeline',hold=decision==='hold';
  useLayoutEffect(()=>{
    const dialog=ref.current;
    dialog.showModal();
    if(decision==='release')dialog.querySelector('button[type=button]')?.focus();
    return ()=>dialog.close();
  },[]);
  async function submit(e){
    e.preventDefault();
    if(busy||timeline)return;
    const payload=register?{kind,received:seconds(received),nonce}:{...refOf(row),basis:basis||({process:'checking',release:'finished'})[decision]};
    if(register||decision==='reschedule'||hold)payload.due=seconds(due);
    if(register&&(payload.received>now||payload.due<payload.received))return fail('Проверь дату получения и срок.');
    if(hold&&(payload.due<=now||payload.due>now+30*86400))return fail('Выбери будущий срок в пределах 30 дней.');
    fail('');
    try{await save({action:decision,...payload});}catch(e){fail(e.message);}
  }
  return <dialog ref={ref} className="stop-dialog case-dialog" aria-labelledby="request-title" onCancel={e=>{e.preventDefault();if(!busy)cancel();}}>
    <form onSubmit={submit}>
      <h3 id="request-title">{register?'Новое обращение':title(row)}</h3>
      {timeline?<Timeline row={row} user={user}/>:<>
        {register&&<>
          <p>Письмо останется в почте. Запиши номер дела в закрытый журнал после регистрации.</p>
          <label className="case-field">Тип обращения<select value={kind} required onChange={e=>setKind(e.target.value)}>
            <option value="" disabled>Выберите тип</option>{Object.entries(kinds).map(([k,text])=><option key={k} value={k}>{text}</option>)}
          </select></label>
          <label className="case-field">Получено · Якутск<input type="datetime-local" required value={received}
            max={inputDate(now)} onInput={e=>setReceived(e.target.value)}/></label>
        </>}
        {decision==='complete'&&<p>Зафиксируй фактический результат после ответа заявителю. Это действие не отправляет письмо и не меняет профиль.</p>}
        {decision==='process'&&<p>Обращение перейдёт в работу. Исходный срок останется прежним.</p>}
        {decision==='release'&&<p>Подтверди, что оснований для хранения больше нет. Через сутки разрешение вступит в силу. {row.source==='report'?'Встреча, отклики, жалобы и история удалятся только после окончания срока встречи и разрешения по всем жалобам.':'Удалятся карточка и история этого обращения. Исходное письмо останется в почте.'} До очистки решение можно отменить.</p>}
        {hold&&<p>Материалы сохранятся до следующего пересмотра. Выбери срок до 30 дней. Просрочка не запускает удаление.</p>}
        <Basis decision={decision} value={basis} change={setBasis}/>
        {(register||hold||decision==='reschedule')&&<>
          <label className="case-field">{hold?'Пересмотреть до':'Контрольный срок'} · Якутск<input type="datetime-local"
            required min={register?received:hold?inputDate(now):inputDate(row.received)} max={hold?inputDate(now+30*86400):undefined}
            value={due} onInput={e=>setDue(e.target.value)}/></label>
          {!hold&&<p>Сверь срок с регламентом и рабочим календарём. Срочные меры прими сразу. Изменение даты не продлевает срок по закону.</p>}
        </>}
      </>}
      {error&&<p className="case-error" role="alert">{error}</p>}
      {!timeline&&<Button type="submit" family="neutral" className={decision==='release'?'caution':''} disabled={busy}>{busy?'Сохраняем…':hold&&row.state==='release'?'Отменить очистку':commands[decision]}</Button>}
      <Button family="neutral" disabled={busy} onClick={cancel}>{timeline?'Закрыть':'Отмена'}</Button>
    </form>
  </dialog>;
}
