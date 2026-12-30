import {Glyph} from './person.jsx';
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
import {BottomSheet} from './sheets.jsx';
import {compact,FloatingField} from './ui.jsx';
import {MeetingPhotoInput} from './meeting-photo-input.jsx';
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
  if(reason==='contactsChanged')return {emoji:'📲',message:'Контакты изменились. Выбери их заново.'};
  if(Object.hasOwn(telegramErrors,reason))return {emoji:'📲',message:telegramErrors[reason]};
  if(reason==='consent')return {emoji:'📄',message:'Условия изменились. Обнови страницу.'};
  if(reason==='school')return {emoji:'👤',message:'Лента профиля изменилась. Проверь её и повтори публикацию.'};
  if(reason==='changed')return {emoji:'📷',message:'Аватар изменился. Проверь профиль и повтори публикацию.'};
  const disabled=['title','place','date','time','fields','limit','slowDown','account'].includes(reason);
  return {...creationWarning(reason),disabled};
}

export function Editor({editorPage,openEditorPage,publish,discardConflict,hidden,seed={},backRef,account}) {
  const [stage,setStage]=useState(()=>firstStage(seed));
  const review=stage==='review';
  const draftOnly=!emailEnabled;
  const submitLabel=draftOnly?'Сохранить черновик':
    account.contactsEnabled&&!account.user?'Войти и продолжить':'Опубликовать';
  const [pendingPhoto,setPendingPhoto]=useState(false);
  const list=useRef();
  const [title,setTitle]=useState(seed.title||'');
  const manual=useRef(new Set(seed.draftId?['date','time','place']:[]));
  const formRef=useRef();
  const [address,setAddress]=useState(()=>({
    place:seed.place||'',point:normalizePoint(seed.point),directions:normalizeDirections(seed)||{}
  }));
  const placeName=address.place;
  const onAddress=!!editorPage;
  const [reviewCover,setReviewCover]=useState(null);
  const [photo,setPhoto]=useState(seed.image||'');
  // При быстром вводе theme — первая подсказка, её можно пересчитать при правке заголовка.
  const [category,setCategory]=useState(seed.draftId?seed.theme:undefined);
  const theme=selectedTheme(title,category);
  const [busy,setBusy] = useState(false);
  const [error,setError]=useState(()=>seed.conflict?formWarning('conflict'):
    seed.error?formWarning(seed.errorCode):null);
  const [conflict,setConflict]=useState(seed.conflict);
  const contacts=useContactFields(account,{meeting:true,disabled:busy,onChange:()=>setError(null),
    visible:review&&!conflict&&!draftOnly&&!!account.user?.school});
  const fileInput = useRef(),fromEntry=useRef(false);
  const [date,setDate]=useState(seed.date||'');
  const [time,setTime]=useState(seed.time||'');
  const ready=canAdvance(stage,{title,place:placeName,date,time});
  const canGoBack=stage!=='title'&&!conflict;
  useLayoutEffect(()=>{
    backRef.current=canGoBack?()=>{
      if(busy||conflict)return;
      setError(null);
      setPendingPhoto(false);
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
    setPendingPhoto(false);
    if(!review)setStage('schedule');
    history.back();
  }
  function clearPhoto(){
    setPhoto('');setPendingPhoto(false);setError(null);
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
      if(!event.nativeEvent.submitter||reviewCover||!contacts.ready)return;
      if(photo&&!draftOnly&&account.user?.school)setReviewCover({photo,owner:account.user.id});
      else create();
      return;
    }
    setPendingPhoto(false);
    setError(null);
    setStage(stage==='title'?(manual.current.has('place')?'schedule':'place'):'review');
  }
  function onKeyDown(event){
    if(event.key!=='Enter'||event.nativeEvent.isComposing||event.target.tagName!=='INPUT')return;
    const input=event.target;
    if(input.closest('.contact-fields')){event.preventDefault();input.blur();return;}
    if(input.type!=='text'||input.closest('.creation-entry'))return;
    event.preventDefault();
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
  async function create(approvedCover) {
    if(!contacts.ready)return;
    setBusy(true);
    setError(null);
    try {
      const details=meetingSubmission({title:title.trim(),date,time,place:placeName.trim(),image:photo});
      await publish({...details,theme,point:address.point,...address.directions},contacts.payload,false,approvedCover);
    } catch(error) {
      if(error.code==='contactsChanged'||Object.hasOwn(telegramErrors,error.code))contacts.reset();
      if(error.code==='consent')contacts.revoke();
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
  const attached=!!photo&&!pendingPhoto;
  return <form id="form" data-stage={stage} aria-busy={busy} hidden={hidden} ref={formRef}
    noValidate onSubmit={submit} onKeyDown={onKeyDown} onInput={()=>setError(null)}>
    <MeetingPhotoInput inputRef={fileInput} busy={busy} setBusy={setBusy}
      setError={message=>setError(message?{message,emoji:'📷'}:null)}
      onPhoto={image=>{setPhoto(image);setPendingPhoto(fromEntry.current);}}/>
    <div className="creation-fields form-scroll" ref={list}>
      <div className="upload" data-picture={attached}>
        <button type="button" className="choose-photo" disabled={busy||!!conflict}
          aria-label={attached?'Заменить фото':'Добавить фото'} onClick={()=>{fromEntry.current=false;fileInput.current.click();}}>
          {attached?<img src={photo} alt="Предпросмотр фото"/>:<Glyph name="add" size={24}/>}
        </button>
        {attached&&<button type="button" className="remove-photo" aria-label="Убрать фото"
          disabled={busy||!!conflict} onClick={clearPhoto}>
          <Glyph name="close" size={16}/>
        </button>}
      </div>
      {stage!=='title'&&<fieldset disabled={busy||!!conflict}>
        <FloatingField name="title" label="Что будем делать?" required maxLength={90} enterKeyHint="next"
          value={title} onChange={e=>suggest(e.target.value)}/>
        <PlaceSummary value={manual.current.has('place')?placeName:''} edit={()=>openEditorPage('address')}/>
        {review&&schedule}
      </fieldset>}
      {stage!=='title'&&!conflict&&<FilterBar topic={theme} setTopic={value=>{setCategory(value);setError(null);}} disabled={busy}/>}
      {contacts.fields}
    </div>
    {(stage!=='place'||error)&&<ActionBar className={'form-actions create-actions'+(review?'':' creation-entry')}>
      {error&&<Notification {...error} onDismiss={()=>setError(null)}/>}
      {conflict&&<div className="draft-conflict">
        <Button fullWidth endIcon={<Glyph name="arrow-right" size={24}/>}
          onClick={()=>window.open('/#meeting-'+encodeURIComponent(conflict.id),'_blank','noopener,noreferrer')}>Открыть публикацию</Button>
        <Button fullWidth family="neutral" disabled={busy} onClick={discardConflict}>Отменить правки</Button>
      </div>}
      {!review&&stage!=='place'&&<EntryRow busy={busy} ready={ready} photo={pendingPhoto?photo:''} attached={attached} removePhoto={clearPhoto}
        nextLabel={stage==='title'?'Продолжить':'Проверить встречу'}
        choosePhoto={()=>{fromEntry.current=true;fileInput.current.click();}}>
        {stage==='title'?<input name="title" id="event-title" value={title} onChange={e=>suggest(e.target.value)}
          required maxLength={90} enterKeyHint="next" aria-label="Что будем делать?" placeholder="Что будем делать?"/>:
          schedule}
      </EntryRow>}
      {review&&!conflict&&<Button className="primary-pill" type="submit" disabled={error?.disabled||!contacts.ready} loading={busy} startIcon={<Glyph name="check" size={24}/>}>
        {submitLabel}
      </Button>}
    </ActionBar>}
    {reviewCover&&review&&reviewCover.photo===photo&&account.user?.id===reviewCover.owner&&!hidden&&
      <BottomSheet label="Опубликовать обложку?" close={()=>setReviewCover(null)} centered={!compact.matches}>
        {(_,exit)=><section className="action-sheet photo-permission">
          <img src={photo} alt="Обложка встречи"/>
          <div className="sheet-copy">
            <h2>Опубликовать обложку?</h2>
            <p>Обложку увидят все, даже без входа. Её можно переслать вместе с приглашением.</p>
            <p>Подтверждаю, что у меня есть права на публикацию и пересылку снимка. На нём нет узнаваемых людей и личных данных. <a href="/requisites.html#cover" target="_blank" rel="noopener noreferrer">Правила</a></p>
          </div>
          <div className="sheet-actions">
            <Button type="button" fullWidth onClick={()=>exit(()=>{
              setReviewCover(null);
              create(reviewCover.photo);
            })}>Подтверждаю и публикую</Button>
            <Button type="button" family="neutral" fullWidth onClick={()=>exit(()=>{
              setReviewCover(null);
              clearPhoto();
            })}>Убрать обложку</Button>
          </div>
        </section>}
      </BottomSheet>}
  </form>;
}
