import {schoolById} from './communities.mjs';
import {Avatar,Author,Glyph} from './person.jsx';
import {enabled as emailEnabled} from './email.jsx';
import {ActionBar,Button,Notification} from './product.jsx';
import {FilterBar} from './feed.jsx';
import {publicIssue} from './public-fields.mjs';
import {meetingIssue,creationWarning,selectedTheme} from './meeting-form.mjs';
import {boardLastDate} from '../src/validation.mjs';
import {useContactFields} from './phone.jsx';
import {telegramErrors} from './contact-fields.mjs';
import {createElement, useRef, useState, useLayoutEffect} from '../vendor/ui.js';
import {parseMessage,meetingSubmission} from '../src/experience.mjs';
import {yakutskNow} from '../src/meetings.mjs';
import {FloatingField} from './ui.jsx';
import {AddressPage,PlaceSummary} from './location-picker.jsx';
import {normalizePoint,normalizeDirections} from './point.mjs';
const dayLabel=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',timeZone:'UTC'});
function ScheduleField({type,label,value,onChange,...props}){
  const display=type==='date'&&value?dayLabel.format(new Date(value+'T00:00:00Z')):value;
  return <div className="schedule-chip" data-filled={!!value}>
    <input name={type} id={'event-'+type} type={type} required value={value} aria-label={label}
      onClick={e=>{if(e.detail&&e.currentTarget.showPicker)try{e.currentTarget.showPicker();}catch{}}}
      onChange={e=>onChange(e.target.value)} {...props}/>
    <span aria-hidden="true">{display||label}</span>
  </div>;
}

function PublicSignature({person,checked,disabled,onChange}){
  const avatar=!!(person.portrait&&person.portraitStamp);
  return <label className="publish-alias">
    <Avatar person={person}/>
    <span className="signature-info">
      <span className="signature-heading">
        <Author person={{...person,telegramVerified:false}}/>
        <span className="author-school">· {schoolById(person.school)?.name}</span>
      </span>
      <span id="organizer-consent-label">{avatar?'Показать ник и аватарку всем':'Показать ник и эмодзи в ленте'}</span>
      {avatar&&<span id="avatar-hint">В ленте и по ссылке без входа. Только картинки без реальных людей и личных данных.</span>}
    </span>
    <input type="checkbox" role="switch" className="contact-switch" name="organizer"
      aria-labelledby="organizer-consent-label" aria-describedby={avatar?'avatar-hint':undefined}
      checked={checked} disabled={disabled}
      onChange={event=>onChange(event.target.checked)}/>
  </label>;
}

// Если нужно исправить данные или подождать, повторная публикация
// недоступна до изменения поля или закрытия сообщения об ошибке.
function formWarning(reason){
  if(reason==='contactsChanged')return {emoji:'📲',message:'Контакты изменились. Выбери их заново.'};
  if(Object.hasOwn(telegramErrors,reason))return {emoji:'📲',message:telegramErrors[reason]};
  if(reason==='consent')return {emoji:'📄',message:'Условия изменились. Обнови страницу.'};
  if(reason==='school')return {emoji:'👤',message:'Лента профиля изменилась. Проверь её и повтори публикацию.'};
  if(reason==='landmark')return {emoji:'📍',message:'Убери контакты из деталей адреса. Для подсказки оставь только ориентир.'};
  if(reason==='alias')return {signature:true,emoji:'👤',message:'Убери контакты из псевдонима'};
  if(reason==='aliasDetails')return {signature:true,emoji:'👤',message:'Убери детали адреса из псевдонима'};
  if(reason==='changed')return {signature:true,emoji:'👤',message:'Подпись изменилась. Проверь профиль'};
  const disabled=['title','place','date','time','fields','limit','slowDown','account'].includes(reason);
  return {...creationWarning(reason),disabled};
}

export function Editor({editorPage,openEditorPage,publish,discardConflict,hidden,seed={},account}) {
  const draftOnly=!emailEnabled;
  const submitLabel=draftOnly?'Сохранить черновик':
    !account.user?'Войти и продолжить':'Опубликовать';
  const [approval,setApproval]=useState(null);
  const user=account.user;
  const signatureKey=JSON.stringify([user?.id,user?.school,user?.name,user?.emoji,user?.avatarColor,user?.statusEmoji,user?.portraitStamp]);
  const needsApproval=!!user?.school&&!draftOnly;
  const approved=approval===signatureKey;
  // Даже возврат к прежнему фото не восстанавливает отметку.
  useLayoutEffect(()=>{setApproval(null);},[signatureKey]);
  const scroll=useRef(0);
  const [title,setTitle]=useState(seed.title||'');
  const manual=useRef(new Set(seed.draftId?['date','time','place']:[]));
  const formRef=useRef();
  const [address,setAddress]=useState(()=>({
    place:seed.place||'',point:normalizePoint(seed.point),directions:normalizeDirections({...seed,landmark:undefined})||{}
  }));
  const placeName=address.place;
  const onAddress=!!editorPage;
  // При быстром вводе theme — первая подсказка, её можно пересчитать при правке заголовка.
  const [category,setCategory]=useState(seed.draftId?seed.theme:undefined);
  const theme=selectedTheme(title,category??(!title.trim()?'coffee':undefined));
  const [busy,setBusy] = useState(false);
  const [error,setError]=useState(()=>seed.conflict?formWarning('conflict'):
    seed.error?formWarning(seed.errorCode):null);
  const [conflict,setConflict]=useState(seed.conflict);
  const [landmark,setLandmark]=useState(seed.landmark||'');
  const contacts=useContactFields(account,{meeting:true,disabled:busy,onChange:()=>setError(null),
    visible:!conflict&&!draftOnly&&!!account.user?.school});
  const [date,setDate]=useState(seed.date||'');
  const [time,setTime]=useState(seed.time||'');
  const canSubmit=!!(title.trim()&&date&&time&&placeName.trim());
  useLayoutEffect(()=>{
    if(hidden||onAddress)return;
    const form=formRef.current,field=form.elements.title;
    const body=form.querySelector('.creation-fields');
    body.scrollTop=scroll.current;
    if(!seed.draftId&&!title&&!scroll.current)field.focus({preventScroll:true});
    return ()=>{scroll.current=body.scrollTop;};
  },[hidden,onAddress]);
  useLayoutEffect(()=>{
    if(hidden||onAddress)return;
    const input=formRef.current.elements.title;
    const fit=()=>{
      input.style.height='auto';
      input.style.height=input.scrollHeight+'px';
    };
    fit();
    const observer=new ResizeObserver(fit);
    observer.observe(input.parentElement);
    return ()=>observer.disconnect();
  },[title,hidden,onAddress]);
  function saveAddress(value){
    manual.current.add('place');
    setAddress(value);
    setError(null);
    history.back();
  }
  function submit(event){
    event.preventDefault();
    if(busy||conflict)return;
    const fields=event.currentTarget.elements;
    const issue=meetingIssue({title,place:placeName,date,time},'review');
    if(issue){
      if(issue==='contact'||issue==='details'){
        if(publicIssue(title))fields.title?.focus();
        else openEditorPage('address');
      }else fields[issue]?.focus();
      setError(formWarning(issue));
      return;
    }
    if(!event.nativeEvent.submitter)return;
    if(publicIssue(landmark)){
      fields.landmark?.focus();
      setError({emoji:'📍',message:'Оставь только ориентир без контактов и номеров помещений'});
      return;
    }
    create();
  }
  function onKeyDown(event){
    if(event.key==='Enter'&&!event.nativeEvent.isComposing&&['title','landmark'].includes(event.target.name)){
      event.preventDefault();
      event.target.blur();
    }
  }
  function suggest(text){
    text=text.replace(/[\r\n]+/g,' ');
    setTitle(text);
    const found=parseMessage(text);
    const free=key=>!manual.current.has(key);
    if(free('time'))setTime(found.time||'');
    if(free('date'))setDate(found.date||'');
    if(free('place'))setAddress(prev=>({...prev,place:found.place||''}));
  }
  async function create() {
    if(!contacts.ready)return;
    setBusy(true);
    setError(null);
    try {
      const details=meetingSubmission({title:title.trim(),date,time,place:placeName.trim()});
      await publish({...details,theme,point:address.point,...address.directions,landmark:landmark.trim()},contacts.payload,needsApproval&&approved,
        needsApproval&&approved&&user.portrait?user.portraitStamp:undefined);
    } catch(error) {
      if(error.code==='contactsChanged'||Object.hasOwn(telegramErrors,error.code))contacts.reset();
      if(error.code==='consent')contacts.revoke();
      setError(formWarning(error.conflict?'conflict':error.code));
      setConflict(error.conflict);
    } finally {setBusy(false);}
  }
  if(onAddress)return <AddressPage key="address" value={address} page={editorPage} open={openEditorPage}
    hidden={hidden} save={saveAddress}/>;
  return <form id="form" data-stage="composer" aria-busy={busy} hidden={hidden} ref={formRef}
    noValidate onSubmit={submit} onKeyDown={onKeyDown} onInput={()=>setError(null)}>
    <div className="creation-fields form-scroll">
      <fieldset className="meeting-composer" disabled={busy||!!conflict}>
        <textarea rows={1} name="title" required maxLength={90} enterKeyHint="done"
          aria-label="Что будем делать?" placeholder="Что будем делать?" value={title} onChange={e=>suggest(e.target.value)}/>
        <FilterBar topic={theme} setTopic={value=>{setCategory(value);setError(null);}} disabled={busy||!!conflict}/>
        <div className="schedule-row" role="group" aria-label="Дата и время">
          <Glyph name="stopwatch" size={24}/>
          <ScheduleField label="Дата" type="date" value={date} min={yakutskNow().slice(0,10)} max={boardLastDate(Date.now())}
            onChange={value=>{manual.current.add('date');setDate(value);}}/>
          <ScheduleField label="Время" type="time" value={time}
            onChange={value=>{manual.current.add('time');setTime(value);}}/>
        </div>
        <PlaceSummary value={placeName} edit={()=>openEditorPage('address')}/>
        <FloatingField name="landmark" label="Как меня найти" example="Например, я в жёлтой куртке"
          autoComplete="off" maxLength={100} enterKeyHint="done" value={landmark} onChange={e=>setLandmark(e.target.value)}/>
      </fieldset>
      {contacts.fields}
      {!conflict&&needsApproval&&<PublicSignature person={user} disabled={busy} checked={approved}
        onChange={checked=>setApproval(checked?signatureKey:null)}/>}
    </div>
    <ActionBar className="form-actions create-actions">
      {error&&<Notification {...error} onDismiss={()=>setError(null)}/>}
      {conflict&&<div className="draft-conflict">
        <Button fullWidth endIcon={<Glyph name="arrow-right" size={24}/>}
          onClick={()=>window.open('/#meeting-'+encodeURIComponent(conflict.id),'_blank','noopener,noreferrer')}>Открыть публикацию</Button>
        <Button fullWidth family="neutral" disabled={busy} onClick={discardConflict}>Отменить правки</Button>
      </div>}
      {!conflict&&<Button className="primary-pill" type="submit" disabled={!canSubmit||!contacts.ready||error?.disabled} loading={busy} startIcon={<Glyph name="check" size={24}/>}>
        {submitLabel}
      </Button>}
    </ActionBar>
  </form>;
}
