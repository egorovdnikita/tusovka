import {Avatar,Glyph} from './person.jsx';
import {enabled as emailEnabled} from './email.jsx';
import {ActionBar,Button,Notification} from './product.jsx';
import {FilterBar} from './feed.jsx';
import {publicIssue} from './public-fields.mjs';
import {meetingIssue,creationWarning,selectedTheme} from './meeting-form.mjs';
import {boardLastDate} from '../src/validation.mjs';
import {createElement, useRef, useState, useLayoutEffect} from '../vendor/ui.js';
import {parseMessage,meetingSubmission} from '../src/experience.mjs';
import {yakutskNow} from '../src/meetings.mjs';
import {FloatingField} from './ui.jsx';
import {EntryRow} from './create-button.jsx';
import {AddressPage,PlaceSummary} from './location-picker.jsx';
import {normalizePoint,normalizeDirections} from './point.mjs';
import {firstStage,canAdvance} from './creation.js';

function ScheduleField({type,label,value,onChange,compact,...props}) {
  const isDate=type==='date';
  const prompt=isDate?'Выбери дату':'Выбери время';
  const display=isDate?value.split('-').reverse().join('.'):value;
  const control=<input name={type} id={'event-'+type} type={type} required value={value}
    aria-label={value?label:prompt}
    onClick={e=>{if(e.detail&&e.currentTarget.showPicker)try{e.currentTarget.showPicker();}catch{}}}
    onChange={e=>onChange(e.target.value)} {...props}/>;
  if(compact)return <div className="schedule-chip" data-filled={!!value}>
    {control}<span aria-hidden="true">{display||prompt}</span>
  </div>;
  return <div className={'float-field schedule-control'+(value?' filled':'')}>
    {control}
    <label htmlFor={'event-'+type}>{value?label:prompt}</label>
    <span className="schedule-value" aria-hidden="true">{display}</span>
  </div>;
}

// Если нужно исправить данные или подождать, повторная публикация
// недоступна до изменения поля или закрытия сообщения об ошибке.
function formWarning(reason){
  if(reason==='consent')return {emoji:'📄',message:'Условия изменились. Обнови страницу.'};
  if(reason==='school')return {emoji:'👤',message:'Лента профиля изменилась. Проверь её и повтори публикацию.'};
  if(reason==='landmark')return {emoji:'📍',message:'Убери контакты из деталей адреса. Для подсказки оставь только ориентир.'};
  if(reason==='alias')return {emoji:'👤',message:'Убери контакты и личные данные из псевдонима в профиле.'};
  if(reason==='changed')return {emoji:'👤',message:'Подпись изменилась. Проверь профиль и повтори публикацию.'};
  const disabled=['title','place','date','time','fields','limit','slowDown','account'].includes(reason);
  return {...creationWarning(reason),disabled};
}

export function Editor({editorPage,openEditorPage,publish,discardConflict,hidden,seed={},backRef,account}) {
  const [stage,setStage]=useState(()=>firstStage(seed));
  const review=stage==='review';
  const draftOnly=!emailEnabled;
  const submitLabel=draftOnly?'Сохранить черновик':
    !account.user?'Войти и продолжить':'Опубликовать';
  const list=useRef();
  const [title,setTitle]=useState(seed.title||'');
  const manual=useRef(new Set(seed.draftId?['date','time','place']:[]));
  const formRef=useRef();
  const [address,setAddress]=useState(()=>({
    place:seed.place||'',point:normalizePoint(seed.point),directions:normalizeDirections(seed)||{}
  }));
  const placeName=address.place;
  const onAddress=!!editorPage;
  // При быстром вводе theme — первая подсказка, её можно пересчитать при правке заголовка.
  const [category,setCategory]=useState(seed.draftId?seed.theme:undefined);
  const theme=selectedTheme(title,category);
  const [busy,setBusy] = useState(false);
  const [error,setError]=useState(()=>seed.conflict?formWarning('conflict'):
    seed.error?formWarning(seed.errorCode):null);
  const [conflict,setConflict]=useState(seed.conflict);
  const [landmark,setLandmark]=useState(seed.landmark||'');
  const [date,setDate]=useState(seed.date||'');
  const [time,setTime]=useState(seed.time||'');
  const ready=canAdvance(stage,{title,place:placeName,date,time});
  const canGoBack=stage!=='title'&&!conflict;
  useLayoutEffect(()=>{
    backRef.current=canGoBack?()=>{
      if(busy||conflict)return;
      setError(null);
      setStage(review?'schedule':'title');
    }:null;
    return ()=>{backRef.current=null;};
  },[stage,canGoBack,busy,backRef,conflict,review]);
  useLayoutEffect(()=>{
    if(hidden||onAddress)return;
    const form=formRef.current,body=list.current;
    body.scrollTop=0;
    const active=stage==='title'?form.elements.title:stage==='schedule'?form.querySelector('.schedule-row'):
      stage==='place'?form.elements.place:form.closest('#side');
    active?.focus({preventScroll:true});
  },[stage,hidden,onAddress]);
  function saveAddress(value){
    manual.current.add('place');
    setAddress(value);
    setError(null);
    if(!review)setStage('schedule');
    history.back();
  }
  function submit(event){
    event.preventDefault();
    if(busy||conflict)return;
    const fields=event.currentTarget.elements;
    const issue=meetingIssue({title,place:placeName,date,time},stage);
    if(issue){
      if(issue==='contact'||issue==='details'){
        if(publicIssue(title))fields.title?.focus();
        else openEditorPage('address');
      }else fields[issue]?.focus();
      setError(formWarning(issue));
      return;
    }
    if(stage==='place'){openEditorPage('address');return;}
    if(review){
      if(!event.nativeEvent.submitter)return;
      if(publicIssue(landmark)){
        fields.landmark?.focus();
        setError({emoji:'📍',message:'Оставь только ориентир без контактов и номеров помещений'});
        return;
      }
      create();
      return;
    }
    setError(null);
    setStage(stage==='title'?(manual.current.has('place')?'schedule':'place'):'review');
  }
  function onKeyDown(event){
    if(event.key!=='Enter'||event.nativeEvent.isComposing||event.target.tagName!=='INPUT')return;
    const input=event.target;
    if(input.type!=='text'||input.closest('.creation-entry'))return;
    event.preventDefault();
    if(input.name==='landmark')input.blur();
    if(input.name==='title')openEditorPage('address');
  }
  function suggest(text){
    setTitle(text);
    const found=parseMessage(text);
    const free=key=>!manual.current.has(key);
    if(free('time'))setTime(found.time||'');
    if(free('date'))setDate(found.date||'');
    if(free('place'))setAddress(prev=>({...prev,place:found.place||''}));
  }
  async function create() {
    setBusy(true);
    setError(null);
    try {
      const details=meetingSubmission({title:title.trim(),date,time,place:placeName.trim()});
      await publish({...details,theme,point:address.point,...address.directions,landmark:landmark.trim()});
    } catch(error) {
      setError(formWarning(error.conflict?'conflict':error.code));
      setConflict(error.conflict);
    } finally {setBusy(false);}
  }
  const schedule=<div className={review?'pair':'schedule-row'} role="group" aria-label="Дата и время" tabIndex={review?undefined:-1}>
    <ScheduleField label="Дата" type="date" compact={!review} value={date} min={yakutskNow().slice(0,10)} max={boardLastDate(Date.now())}
      onChange={value=>{manual.current.add('date');setDate(value);}}/>
    <ScheduleField label="Время" type="time" compact={!review} value={time}
      onChange={value=>{manual.current.add('time');setTime(value);}}/>
  </div>;
  if(onAddress)return <AddressPage key="address" value={address} page={editorPage} open={openEditorPage}
    hidden={hidden} save={saveAddress}/>;
  return <form id="form" data-stage={stage} aria-busy={busy} hidden={hidden} ref={formRef}
    noValidate onSubmit={submit} onKeyDown={onKeyDown} onInput={()=>setError(null)}>
    <div className="creation-fields form-scroll" ref={list}>
      {stage!=='title'&&<fieldset disabled={busy||!!conflict}>
        <FloatingField name="title" label="Что будем делать?" required maxLength={90} enterKeyHint="next"
          value={title} onChange={e=>suggest(e.target.value)}/>
        <PlaceSummary value={manual.current.has('place')?placeName:''} edit={()=>openEditorPage('address')}/>
        {review&&schedule}
      </fieldset>}
      {stage!=='title'&&!conflict&&<FilterBar topic={theme} setTopic={value=>{setCategory(value);setError(null);}} disabled={busy}/>}
      {review&&!conflict&&<div className="wayfinding">
        <FloatingField name="landmark" label="Как меня найти" aria-describedby="landmark-hint" autoComplete="off" maxLength={100} enterKeyHint="done"
          disabled={busy} value={landmark} onChange={e=>setLandmark(e.target.value)}/>
        <p id="landmark-hint">Необязательно. Подсказку увидят только участники. Например, «У входа, с синим рюкзаком».</p>
      </div>}
      {review&&!conflict&&account.user?.school&&<p className="publish-alias">
        <Avatar person={account.user}/>
        <span><strong>{account.user.name}</strong> · Видно всем<br/>
          Используй псевдоним без личных данных. <a href="/requisites.html#avatar" target="_blank" rel="noopener noreferrer">Условия</a>
        </span>
      </p>}
    </div>
    {(stage!=='place'||error)&&<ActionBar className={'form-actions create-actions'+(review?'':' creation-entry')}>
      {error&&<Notification {...error} onDismiss={()=>setError(null)}/>}
      {conflict&&<div className="draft-conflict">
        <Button fullWidth endIcon={<Glyph name="arrow-right" size={24}/>}
          onClick={()=>window.open('/#meeting-'+encodeURIComponent(conflict.id),'_blank','noopener,noreferrer')}>Открыть публикацию</Button>
        <Button fullWidth family="neutral" disabled={busy} onClick={discardConflict}>Отменить правки</Button>
      </div>}
      {!review&&stage!=='place'&&<EntryRow busy={busy} ready={ready}
        nextLabel={stage==='title'?'Продолжить':'Проверить встречу'}>
        {stage==='title'?<input name="title" id="event-title" value={title} onChange={e=>suggest(e.target.value)}
          required maxLength={90} enterKeyHint="next" aria-label="Что будем делать?" placeholder="Что будем делать?"/>:
          schedule}
      </EntryRow>}
      {review&&!conflict&&<Button className="primary-pill" type="submit" disabled={error?.disabled} loading={busy} startIcon={<Glyph name="check" size={24}/>}>
        {submitLabel}
      </Button>}
    </ActionBar>}
  </form>;
}
