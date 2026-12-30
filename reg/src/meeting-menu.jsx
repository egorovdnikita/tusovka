import {FluentEmoji} from './fluent-emoji.jsx';
import {createElement,Fragment,useEffect,useRef,useState} from '../vendor/ui.js';
import {reasons as commonReasons} from './validation.mjs';
import {Button,ContextMenu,InlineAlert,RadioOption} from './product.jsx';
import {Glyph} from './person.jsx';
import {meetingPNG,savePNG} from './meeting-png.js';
import {canLeaveMeeting,meetingLink} from './event-model.mjs';
import {copyEventText,copyPlainText,ManualCopy} from './event-copy.jsx';
import {Story} from './sharing.jsx';
import {BottomSheet} from './sheets.jsx';
import {ContactConfirmation} from './contact-controls.jsx';
import {telegramAccess} from './contact-fields.mjs';
import {ended} from './experience.mjs';

export function ReportReceipt({receipt,mobile,close,restore}){
  const [feedback,setFeedback]=useState('');
  const {number,duplicate,temporary}=receipt;
  const title=duplicate?'Жалоба уже принята':'Жалоба отправлена';
  const valid=Number.isSafeInteger(number)&&number>0;
  async function copy(){
    const copied=await copyPlainText(String(number));
    setFeedback(copied?'Номер скопирован':'Выдели номер и скопируй его вручную');
  }
  return <BottomSheet label={title} centered={!mobile} close={close}>
    {(hide,exit)=><section className="action-sheet">
      <div className="illustration" aria-hidden="true"><FluentEmoji symbol="🙈"/></div>
      <div className="sheet-copy">
        <h2>{title}</h2>
        {valid&&<p className="report-number">Номер обращения <strong>№ {number}</strong></p>}
        <p aria-live="polite">{feedback||(temporary?'Встреча скрыта до перезагрузки':'Встреча скрыта из твоей ленты')}</p>
      </div>
      <div className="sheet-actions">
        {valid&&<Button fullWidth onClick={copy}>Скопировать номер</Button>}
        <Button family="neutral" fullWidth onClick={()=>exit(restore)}>Вернуть встречу в ленту</Button>
        <Button family="neutral" appearance="ghost" fullWidth onClick={hide}>Закрыть</Button>
      </div>
    </section>}
  </BottomSheet>;
}

const reasons=[...commonReasons.slice(0,-1),'Пользователю нет 18 лет',commonReasons.at(-1)];

function ReportSheet({item,onLogin,report,notify,mobile,close}){
  const [reason,setReason]=useState(reasons[0]);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const sending=useRef(false);
  const title=onLogin?'Войди в профиль':'Что случилось?';
  async function submit(exit){
    if(sending.current||!reason)return;
    setBusy(true);
    sending.current=true;
    setError('');
    try{
      // После подтверждения родитель убирает карточку вместе с меню и шторкой.
      await report(item.id,reason);
    }catch(e){
      sending.current=false;
      setBusy(false);
      if(e.code==='reportLimit'){
        exit(()=>{close();notify('Достигнут лимит жалоб за час',3000,'⏳');});
        return;
      }
      setError(e.message);
    }
  }
  return <BottomSheet label={title} close={close} centered={!mobile} busy={busy}>
    {(hide,exit)=><section className="action-sheet report-sheet">
      <div className="illustration" aria-hidden="true"><FluentEmoji symbol={onLogin?'🔐':'🚩'}/></div>
      <div className="sheet-copy">
        <h2>{title}</h2>
        {onLogin&&<p>Чтобы отправить жалобу на встречу, войди в профиль или напиши оператору.</p>}
      </div>
      {onLogin?<div className="sheet-actions">
        <Button fullWidth onClick={()=>exit(()=>{close();onLogin();})}>Войти</Button>
        <Button fullWidth family="neutral" onClick={()=>exit(()=>{close();location.assign('/requisites.html#complaints');})}>Написать</Button>
      </div>:<Fragment>
        <fieldset aria-label="Причина жалобы">
          {reasons.map(text=><RadioOption key={text} name="reason" selected={text===reason}
            choose={()=>{setReason(text);setError('');}} busy={busy}>{text}</RadioOption>)}
        </fieldset>
        {error&&<InlineAlert>{error}</InlineAlert>}
        <Button fullWidth loading={busy} disabled={busy||!reason} startIcon={<Glyph name="check" size={24}/>}
          onClick={()=>submit(exit)}>{error?'Повторить':'Отправить и скрыть'}</Button>
      </Fragment>}
    </section>}
  </BottomSheet>;
}

export function MeetingMenu({item,user,account,reload,now,like,report,mobile,notify,onStop,onLogin}){
  const [sheet,setSheet]=useState('');
  const [leaving,setLeaving]=useState(false);
  const [busy,setBusy]=useState(false);
  const pending=useRef(null);
  useEffect(()=>()=>pending.current?.abort(),[item.id,item.listed,item.version]);
  function close(){setSheet('');}
  async function download(){
    if(pending.current||!item.listed)return;
    const task=pending.current=new AbortController();
    setBusy(true);
    try{
      const file=await meetingPNG(item,document.createElement('canvas'),task.signal);
      if(!task.signal.aborted)savePNG(file);
    }catch{
      if(!task.signal.aborted)notify('Не удалось скачать картинку',3000,'📥');
    }finally{
      if(pending.current===task){pending.current=null;setBusy(false);}
    }
  }
  async function copy(){
    if(!await copyEventText(meetingLink(item,location.href),notify))setSheet('copy');
  }
  async function leave(){
    if(leaving||!canLeaveMeeting(user,item,now))return;
    setLeaving(true);
    try{await like(item);}
    catch(error){notify(error.message);}
    finally{setLeaving(false);}
  }
  const items=[
    {label:'Добавить в сторис',icon:'share',onClick:()=>setSheet('story')},
    {label:'Скопировать ссылку',icon:'link-round',onClick:copy},
    {label:'Скачать картинку',icon:'download-minimalistic',onClick:download,disabled:busy}
  ];
  const sharing=item.canRevokeContacts===true;
  const manage=item.mine&&user?.id&&item.listed&&!ended(item,now)&&
    (sharing||item.visibilityVersion&&telegramAccess(account,true)==='connect');
  if(manage)items.push({label:'Показывать Telegram участникам',checked:sharing,
    onClick:()=>setSheet(sharing?'revoke':'share')});
  if(item.mine&&onStop)items.push({label:'Прекратить показ',icon:'eye-closed',danger:true,onClick:onStop});
  if(!item.mine)items.push({label:'Пожаловаться',icon:'danger-triangle',onClick:()=>setSheet('report')});
  if(canLeaveMeeting(user,item,now))items.push({label:'Отказаться от участия',icon:'logout',
    danger:true,onClick:leave,disabled:leaving});
  return <Fragment>
    <ContextMenu label="Действия со встречей" triggerClass="meeting-options" items={items}/>
    {manage&&((sharing&&sheet==='revoke')||(!sharing&&sheet==='share'))&&
      <ContactConfirmation key={sheet+':'+item.visibilityVersion+':'+account.contacts?.revision}
        id={item.id} profileId={user.id} account={account} share={!sharing}
        visibilityVersion={item.visibilityVersion} close={close}
        done={()=>{close();reload();notify(sharing?'Контакты скрыты':'Telegram доступен участникам',3000,'✅');}}/>}
    {sheet==='story'&&item.listed&&<Story item={item} close={close}/>}
    {sheet==='report'&&<ReportSheet {...{item,report,mobile,notify,onLogin,close}}/>}
    {sheet==='copy'&&<ManualCopy value={meetingLink(item,location.href)} close={close}/>}
  </Fragment>;
}
