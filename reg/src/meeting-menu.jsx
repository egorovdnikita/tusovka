import {FluentEmoji} from './fluent-emoji.jsx';
import {createElement,Fragment,useRef,useState} from '../vendor/ui.js';
import {reasons as commonReasons} from './validation.mjs';
import {Button,ContextMenu,InlineAlert,RadioOption} from './product.jsx';
import {api} from './api.mjs';
import {Avatar,Glyph} from './person.jsx';
import {canLeaveMeeting,meetingLink} from './event-model.mjs';
import {copyEventText,copyPlainText,ManualCopy} from './event-copy.jsx';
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
    {(hide,exit)=><section className="action-sheet report-receipt">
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

const ageReason='Пользователю нет 18 лет';
const reasons=[...commonReasons.slice(0,-1),ageReason,commonReasons.at(-1)];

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
    {(hide,exit)=><section className="action-sheet report-sheet" data-compact-reasons={!onLogin&&reason!==ageReason||undefined}>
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

function AvatarPermission({item,user,close,done,mobile}){
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const sending=useRef(false);
  async function confirm(exit){
    if(sending.current)return;
    sending.current=true;
    setBusy(true);
    setError('');
    try{
      const result=await api.setPublicAvatar(user.id,item.id,user.portraitStamp);
      if(result.avatarVisible!==true)throw Error('Не удалось подтвердить показ аватарки.');
      exit(done);
    }catch(e){
      sending.current=false;
      setBusy(false);
      setError(e.message);
    }
  }
  return <BottomSheet label="Показать аватарку всем?" close={close} centered={!mobile} busy={busy}>
    {(hide,exit)=><section className="action-sheet avatar-permission">
      <Avatar person={user} large/>
      <div className="sheet-copy">
        <h2>Показать аватарку всем?</h2>
        <p>Аватарку увидят все, кто откроет ленту или ссылку на эту встречу, даже без входа. Чтобы убрать её, выбери «Скрыть подпись».</p>
        <p>Только картинки без реальных людей и личных данных. <a href="/requisites.html#avatar" target="_blank" rel="noopener noreferrer">Условия</a></p>
      </div>
      <div className="sheet-actions">
        <InlineAlert>{error}</InlineAlert>
        <Button fullWidth disabled={busy} loading={busy} onClick={()=>confirm(exit)}>Показать всем</Button>
        <Button fullWidth family="neutral" disabled={busy} onClick={hide}>Отмена</Button>
      </div>
    </section>}
  </BottomSheet>;
}

export function MeetingMenu({item,user,account,reload,now,like,report,mobile,notify,onStop,onHideSignature,onLogin}){
  const [sheet,setSheet]=useState('');
  const [leaving,setLeaving]=useState(false);
  function close(){setSheet('');}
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
  const items=[{label:'Скопировать ссылку',icon:'link-round',onClick:copy}];
  const canShareAvatar=item.mine&&onHideSignature&&!item.avatarVisible&&user?.portrait&&user.portraitStamp;
  if(canShareAvatar)items.push({label:'Показать аватарку всем',icon:'gallery',onClick:()=>setSheet('avatar:'+user.portraitStamp)});
  if(item.mine&&onHideSignature)items.push({label:'Скрыть подпись',icon:'eye-closed',onClick:onHideSignature});
  const sharing=item.canRevokeContacts===true;
  const manage=item.mine&&user?.id&&item.listed&&!ended(item,now)&&
    (sharing||item.visibilityVersion&&telegramAccess(account,true)==='connect');
  if(manage)items.push({label:'Показывать Telegram участникам',checked:sharing,
    onClick:()=>setSheet(sharing?'revoke':'share')});
  if(item.mine&&onStop)items.push({label:'Прекратить показ',icon:'close-circle',danger:true,onClick:onStop});
  if(!item.mine)items.push({label:'Пожаловаться',icon:'danger-triangle',onClick:()=>setSheet('report')});
  if(canLeaveMeeting(user,item,now))items.push({label:'Отказаться от участия',icon:'logout',
    danger:true,onClick:leave,disabled:leaving});
  return <Fragment>
    <ContextMenu label="Действия со встречей" triggerClass="meeting-options" items={items}/>
    {canShareAvatar&&sheet==='avatar:'+user.portraitStamp&&<AvatarPermission {...{item,user,close,mobile}}
      done={()=>{close();reload();notify('Аватарка видна всем',3000,'✅');}}/>}
    {manage&&((sharing&&sheet==='revoke')||(!sharing&&sheet==='share'))&&
      <ContactConfirmation key={sheet+':'+item.visibilityVersion+':'+account.contacts?.revision}
        id={item.id} profileId={user.id} account={account} share={!sharing}
        visibilityVersion={item.visibilityVersion} close={close}
        done={()=>{close();reload();notify(sharing?'Контакты скрыты':'Telegram доступен участникам',3000,'✅');}}/>}
    {sheet==='report'&&<ReportSheet {...{item,report,mobile,notify,onLogin,close}}/>}
    {sheet==='copy'&&<ManualCopy value={meetingLink(item,location.href)} close={close}/>}
  </Fragment>;
}
