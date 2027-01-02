import {useEmail} from './email.jsx';
import {Loader} from './ui.jsx';
import {api} from './api.mjs';
import {Button} from './product.jsx';
import {createElement,Fragment,useEffect,useLayoutEffect,useState,useRef} from '../vendor/ui.js';
import {Deadline,Basis,basisLabel,CaseCard,CaseDialog} from './casework.jsx';
import {Incidents,IncidentDialog} from './incidents.jsx';
import {Avatar} from './person.jsx';

const date=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Yakutsk'});
const stamp=value=>date.format(value*1000);
const labels={keep:'Встречу оставили',hide:'Встречу сняли',closed:'Показ уже завершён'};
const actions={removePortrait:'Удалить фото',underage:'Ограничить профиль',restoreAge:'Снять ограничение',keep:'Оставить',hide:'Снять с показа',closed:'Закрыть жалобу'};
const warnings={
  removePortrait:'Фото исчезнет из профиля и всех встреч. Участник сможет загрузить новое.',
  underage:'Только если подтверждено, что организатору нет 18 лет. Все его активные встречи и записи на встречи будут сняты без возможности восстановления. Доступ к профилю можно вернуть в истории.',
  restoreAge:'После подтверждения возраста пользователь сможет вернуться. Встречи и отклики не восстановятся.',
  keep:'Эта жалоба закроется. Встреча останется в ленте. Другие жалобы будут рассмотрены отдельно.',
  hide:'Встреча перестанет открываться у всех. Все открытые жалобы на встречу закроются. Вернуть её в ленту нельзя.',
  closed:'Все открытые жалобы на эту встречу закроются. Встреча уже недоступна.'
};

function Confirm({row,decision,cancel,save,busy}){
  const ref=useRef(),[basis,setBasis]=useState('');
  useLayoutEffect(()=>{
    const dialog=ref.current;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  return <dialog ref={ref} className="stop-dialog" aria-labelledby="decision-title"
    onCancel={event=>{event.preventDefault();if(!busy)cancel();}}>
    <h3 id="decision-title">{decision==='removePortrait'?'Удалить фото профиля?':'Жалоба №'+row.id}</h3>
    {decision==='removePortrait'&&<div className="case-author"><Avatar person={row}/>{row.name}</div>}
    {row.title&&<strong>{row.title}</strong>}
    <p>{warnings[decision]}</p>
    {decision!=='removePortrait'&&<Basis decision={decision} value={basis} change={setBasis}/>}
    <Button family="neutral" className="soft-pill" disabled={busy} onClick={cancel}>Отмена</Button>
    <Button family="neutral" className={'soft-pill'+(['hide','underage','removePortrait'].includes(decision)?' caution':'')} disabled={busy||(['keep','hide'].includes(decision)&&!basis)} onClick={()=>save(basis||undefined)}>
      {busy?'Сохраняем…':actions[decision]}
    </Button>
  </dialog>;
}

function Report({row,choose,now}){
  const item={id:row.meeting,photo:row.photo,version:1};
  return <article className="case-card">
    <div className="case-meta"><span>Жалоба №{row.id}</span><time>{stamp(row.created)}</time></div>
    <h3>{row.reason}</h3>
    {row.due?<Deadline due={row.due} now={now}/>:<p>{basisLabel(row.basis)}</p>}
    {row.author&&<div className="case-author">
      <Avatar person={row.author}/>
      <span>{row.author.name}</span>
    </div>}
    {row.active?<strong>{row.title}</strong>:<p>Встреча больше не показывается</p>}
    {row.place&&<p>{row.place} · {stamp(row.starts)}</p>}
    {choose?<div className="case-actions">
      {[...(row.active?['keep','hide']:['closed']),...(row.reason==='Пользователю нет 18 лет'&&row.active?['underage']:[])].map(action=><Button key={action} family="neutral" size="s"
        className={'soft-pill'+(['hide','underage'].includes(action)?' caution':'')} onClick={()=>choose({row,decision:action})}>{actions[action]}</Button>)}
    </div>:<div className="case-meta"><b>{labels[row.verdict]||'На рассмотрении'}</b>
      {row.decided&&<time>{stamp(row.decided)}</time>}</div>}
  </article>;
}

function topOfQueue(){
  document.getElementById('page-scroll').scrollTop=0;
  window.scrollTo(0,0);
}

function Cases({user}){
  const [notice,notify]=useState('');
  useEffect(()=>{
    if(!notice)return;
    const timer=setTimeout(()=>notify(''),3000);
    return ()=>clearTimeout(timer);
  },[notice]);
  const [view,setView]=useState('reports'),[pages,setPages]=useState([0]);
  const [archive,setArchive]=useState(false),[signalOffset,setSignalOffset]=useState(0);
  const safety=view==='incidents';
  const history=view==='history',journal=view==='requests'||view==='reviews';
  const [result,setResult]=useState(null),[error,fail]=useState(''),[saving,setSaving]=useState(false);
  const [choice,choose]=useState(null),[version,refresh]=useState(0);
  const current=useRef(false),locked=useRef(false);
  const reload=()=>refresh(n=>n+1);
  useLayoutEffect(()=>{
    current.current=true;
    const controller=new AbortController();
    setResult(null);fail('');choose(null);
    async function read(){
      try{
        const data=view==='photos'?await api.portraits(user.id,pages.at(-1),controller.signal):
          safety?await api.incidents(user.id,archive,pages.at(-1),signalOffset,controller.signal):
          journal?await api.caseList(user.id,view,pages.at(-1),controller.signal):await api.reports(user.id,history,pages.at(-1),controller.signal);
        if(controller.signal.aborted||document.hidden)return;
        if(!data.items.length&&pages.length>1){setPages(p=>p.slice(0,-1));return;}
        if(safety&&signalOffset>0&&!data.signals.length){setSignalOffset(n=>n-10);return;}
        setResult(data);
      }catch(e){
        if(!controller.signal.aborted)fail(e.status?e.message:'Не удалось загрузить список.');
      }
    }
    function hide(){
      controller.abort();setResult(null);choose(null);
    }
    function visible(){if(document.hidden)hide();else reload();}
    document.addEventListener('visibilitychange',visible);
    window.addEventListener('pagehide',hide);
    if(!document.hidden)read();
    return ()=>{
      current.current=false;
      controller.abort();
      document.removeEventListener('visibilitychange',visible);
      window.removeEventListener('pagehide',hide);
    };
  },[pages,view,version,user.id,archive,signalOffset]);
  useEffect(()=>{
    if(!result||choice||saving)return;
    const timer=setTimeout(reload,60000);
    return ()=>clearTimeout(timer);
  },[result,choice,saving]);
  function change(next){
    setResult(null);choose(null);
    setView(next);setSignalOffset(0);setArchive(false);
    setPages([0]);
    topOfQueue();
  }
  async function save(basis){
    if(locked.current)return;
    locked.current=true;
    setSaving(true);
    const {row,decision}=choice;
    try{
      const receipt=decision==='removePortrait'?await api.removePortrait(user.id,row.stamp):await api.decide(user.id,row,decision,basis);
      if(current.current){
        notify(receipt.removed?'Фото удалено':receipt.restored?'Ограничение снято':receipt.restricted?'Доступ ограничен':receipt.count===1?'Жалоба №'+row.id+' рассмотрена':'Закрыто жалоб — '+receipt.count);
        reload();
      }
    }catch(e){
      if(current.current){
        setResult(null);
        fail(e.status?e.message:'Ответ не получен. Проверь историю перед повтором.');
      }
    }finally{
      locked.current=false;
      if(current.current){setSaving(false);choose(null);}
    }
  }
  async function saveCase(fields){
    if(locked.current)return;
    locked.current=true;
    setSaving(true);
    try{
      const receipt=await (safety?api.incidentAction:api.caseAction)(user.id,fields);
      if(current.current){
        notify(safety?(fields.action==='register'?'Инцидент №'+receipt.id+' зарегистрирован':'Действие записано'):fields.action==='register'?'Обращение №'+receipt.id+' зарегистрировано':'Решение записано');
        choose(null);reload();
      }
    }finally{
      locked.current=false;
      if(current.current)setSaving(false);
    }
  }
  return <section className="case-list">
    <div className="case-tools">
      {Object.entries({reports:'Жалобы',photos:'Фото',requests:'Обращения',reviews:'Хранение',history:'История',incidents:'Инциденты'}).map(([value,label])=>
        <button key={value} type="button" aria-pressed={view===value} disabled={saving} onClick={()=>change(value)}>
          {label}{result?.late?.[value]>0&&<span aria-label={'Просрочено: '+result.late[value]}> · {result.late[value]}</span>}
        </button>)}
      <button type="button" disabled={saving} onClick={reload}>Обновить</button>
    </div>
    {result?.security?.paused&&<strong className="case-error" role="status">Публичные подписи и закрытые детали встреч временно скрыты</strong>}
    {!safety&&result?.security&&(result.security.signals>0||result.security.open>0)&&
      <Button family="neutral" size="s" disabled={saving} onClick={()=>change('incidents')}>
        Инциденты · {result.security.open}　Сигналы · {result.security.signals}
      </Button>}
    <div className="case-intro">
      <p>{{photos:'Здесь можно удалить фото, которое нарушает правила. Профиль останется.',reports:'На проверку жалобы отводим 24 часа. Срочные обращения проверяй сразу.',
        requests:'Вноси обращения из почты вручную. Ответ отправляй в исходной переписке.',
        reviews:'Проверяй основания хранения после решения и далее каждые 30 дней или раньше. Просрочка не запускает удаление.',
        incidents:'Только внутренний учёт. Уведомления в Роскомнадзор подаются отдельно. Сроки отсчитываются с момента выявления.',
        history:'Решения по жалобам. Последующие действия смотри в разделе «Хранение».'}[view]}</p>
      <small>Время Якутска.{!safety&&' Числа на вкладках показывают просроченные дела.'}</small>
      {view==='requests'&&result&&<Button family="neutral" disabled={saving} onClick={()=>choose({decision:'register'})}>Добавить обращение</Button>}
    </div>
    {history&&result?.restrictions?.map(row=><article key={row.id} className="case-card">
      <h3>Ограничение 18+ · жалоба №{row.id}</h3>
      <time>{stamp(row.created)}</time>
      <Button family="neutral" disabled={saving} onClick={()=>choose({row,decision:'restoreAge'})}>Снять ограничение</Button>
    </article>)}
    {error?<p role="alert">{error}</p>:!result?<p role="status">Загружаем…</p>:
      safety?<Incidents data={result} {...{archive,signalOffset,choose,saving}} move={setSignalOffset}
        toggle={v=>{setResult(null);setArchive(v);setPages([0]);setSignalOffset(0);}}/>:
      !result.items.length?<p role="status">{{photos:'Загруженных фото пока нет',history:'Решений пока нет',requests:'Нет открытых обращений',reviews:'Нет материалов для пересмотра',reports:'Нет открытых жалоб'}[view]}</p>:
      view==='photos'?result.items.map(row=><article className="case-card" key={row.stamp}>
        <div className="case-author"><Avatar person={row} large/><strong>{row.name}</strong></div>
        <Button family="danger" size="s" disabled={saving} onClick={()=>choose({row,decision:'removePortrait'})}>Удалить фото</Button>
      </article>):
      journal?result.items.map(row=><CaseCard key={row.source+row.id} row={row} now={result.now} choose={choose} saving={saving}/>):
      result.items.map(row=><Report key={row.id} now={result.now} row={row} choose={history||saving?null:choose}/>)}
    {(pages.length>1||result?.next)&&<div className="case-tools">
      {pages.length>1&&<button type="button" disabled={saving} onClick={()=>{setPages(p=>p.slice(0,-1));topOfQueue();}}>Назад</button>}
      {result?.next&&<button type="button" disabled={saving} onClick={()=>{setPages([...pages,result.next]);topOfQueue();}}>Дальше</button>}
    </div>}
    {notice&&<div id="toast" role="status">{notice}</div>}
    {choice&&journal&&<CaseDialog {...choice} now={result.now} user={user} busy={saving} cancel={()=>choose(null)} save={saveCase}/>}
    {choice&&safety&&<IncidentDialog {...choice} now={result.now} busy={saving} cancel={()=>choose(null)} save={saveCase}/>}
    {choice&&!journal&&!safety&&<Confirm {...choice} busy={saving} cancel={()=>choose(null)} save={save}/>}
  </section>;
}

export function Admin(){
  const {checking,user,error,refresh,monitor}=useEmail();
  if(checking)return <Loader/>;
  return <main className="admin-page">
      <header><h1>Модерация</h1><a href="/">К ленте</a></header>
      {user?.moderator&&monitor&&<p className="profile-note" role="status">
        {!monitor.checked||Date.now()-monitor.checked*1000>25*60000?'Нет свежей проверки хостинга':
          monitor.issues.length?monitor.issues.map(code=>({site:'Сбой сайта или резервной копии',late:'Плановая проверка GitHub задерживается',unknown:'Статус GitHub недоступен'})[code]).join(' · '):
          'Сайт и расписание GitHub проверены'}
        {monitor.checked?' · '+new Date(monitor.checked*1000).toLocaleTimeString('ru-RU'):''}
        {monitor.mailFailed?' · Не удалось отправить уведомление':''}
      </p>}
      {user?.ageStatus?<section className="admin-access"><a href="/">Проверить доступ 18+</a></section>:user?.moderator?<Cases key={user.id} user={user}/>:
        <section className="admin-access">
          {error?<><p role="alert">{error}</p><button type="button" onClick={()=>refresh()}>Повторить</button></>:
            user?<p>Нет доступа к модерации.</p>:
              <><p>Войди в профиль модератора и вернись на эту вкладку.</p>
                <a href="/#mine" target="_blank" rel="noopener noreferrer">Войти в профиль</a></>}
        </section>}
  </main>;
}
