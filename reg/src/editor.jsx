import {Glyph} from './person.jsx';
import {enabled as emailEnabled} from './email.jsx';
import {ActionBar,Button,Notification} from './product.jsx';
import {BottomSheet} from './sheets.jsx';
import {meetingIssue,creationWarning,selectedTheme} from './meeting-form.mjs';
import {boardLastDate} from '../src/validation.mjs';
import {createElement, useRef, useState, useEffect, useLayoutEffect} from '../vendor/ui.js';
import {parseMessage,meetingSubmission} from '../src/experience.mjs';
import {yakutskNow,themes} from '../src/meetings.mjs';
import {CategoryIcon, compact, FloatingField} from './ui.jsx';
import {MeetingPhotoInput} from './meeting-photo-input.jsx';
import {EntryRow} from './create-button.jsx';
import {MapPicker,LocationFeeds,PlaceSummary,PlaceSuggestions} from './location-picker.jsx';
import {placement,restoredChoices} from './location.mjs';
import {cityData,searchCity,districtFor,findPoint} from './city.mjs';
import {normalizePoint,normalizeDirections} from './point.mjs';
import {stages,firstStage,canAdvance} from './creation.js';

function revealPlace(body){
  const active=body.querySelector('#place-suggestions [aria-selected=true]');
  if(!active)body.scrollTop=body.scrollHeight;
  (active||body.querySelector('#place-suggestions button'))?.scrollIntoView({block:'nearest'});
}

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

function CategoryPicker({value,select,disabled,opening}){
  const [open,setOpen]=useState(false);
  const trigger=useRef();
  useLayoutEffect(()=>{
    if(!open&&trigger.current)trigger.current.focus({preventScroll:true});
  },[open]);
  return <div className="creation-category">
    <Button family="neutral" className="chip" size="xxs" aria-haspopup="dialog" aria-expanded={open}
      aria-label={'Категория встречи: '+themes[value]} disabled={disabled} startIcon={<CategoryIcon theme={value}/>} endIcon={<Glyph name="alt-arrow-down" size={16}/>}
      onClick={e=>{trigger.current=e.currentTarget;opening();setOpen(true);}}>{themes[value]}</Button>
    {open&&<BottomSheet label="Категория встречи" centered={!compact.matches} close={()=>setOpen(false)}>
      {hide=><section className="category-sheet">
        <h2>Категория встречи</h2>
        <div className="category-choices">
          {Object.entries(themes).map(([key,label])=>
            <Button key={key} className="chip" size="xxs" family={key===value?'static':'neutral'} aria-pressed={key===value}
              startIcon={<CategoryIcon theme={key}/>} onClick={()=>{select(key);hide();}}>{label}</Button>)}
        </div>
      </section>}
    </BottomSheet>}
  </div>;
}

// Если нужно исправить данные или подождать, повторная публикация
// недоступна до изменения поля или закрытия сообщения об ошибке.
function formWarning(reason){
  if(reason==='changed')return {emoji:'📷',message:'Аватар изменился. Проверь профиль и повтори публикацию.'};
  const disabled=['title','place','date','time','fields','limit','slowDown','account'].includes(reason);
  return {...creationWarning(reason),disabled};
}

function PhotoHint(){
  const [visible,setVisible]=useState(true);
  useEffect(()=>{
    const timeout=setTimeout(()=>setVisible(false),3000);
    return ()=>clearTimeout(timeout);
  },[]);
  return visible?<span className="photo-tip" data-status="warning">Можешь еще фото добавить</span>:null;
}

function PublicationNote(){
  return <div className="legal-note">
    <Glyph name="info-circle" size={24}/>
    <div>Встречу, имя и аватар увидят все. Не указывай личные адреса и чужие данные.
      <div className="publication-links">
        <a href="/requisites.html#rules" target="_blank" rel="noopener noreferrer">Правила</a>
        <a href="/requisites.html#distribution" target="_blank" rel="noopener noreferrer">Формы согласий</a>
      </div>
    </div>
  </div>;
}

export function Editor({currentFeed,publish,discardConflict,hidden,seed={},backRef}) {
  const [stage,setStage]=useState(()=>firstStage(seed));
  const review=stage==='review';
  const draftOnly=!emailEnabled;
  const [pendingPhoto,setPendingPhoto]=useState(false);
  const list=useRef();
  const [title,setTitle]=useState(seed.title||'');
  const manual=useRef(new Set(seed.draftId?['date','time','place']:[]));
  const formRef=useRef();
  const [placeName,setPlaceName] = useState(seed.place||'');
  const [photo,setPhoto]=useState(seed.image||'');
  // При быстром вводе theme — первая подсказка, её можно пересчитать при правке заголовка.
  const [category,setCategory]=useState(seed.draftId?seed.theme:undefined);
  const [choices,setChoices]=useState(()=>restoredChoices(seed));
  const [editPlace,setEditPlace]=useState(null);
  const confirmedPlace=useRef(seed.draftId?seed.place:'');
  const [suggestion,setSuggestion]=useState(-1);
  const [dismissed,setDismissed]=useState(false);
  const [point,setPoint]=useState(()=>normalizePoint(seed.point));
  const [directions,setDirections]=useState(()=>normalizeDirections(seed)||{});
  const [city,setCity]=useState();
  useEffect(()=>{
    if(stage==='title'||city)return;
    let active=true;
    cityData('cityCatalog').then(data=>{if(active)setCity(data);}).catch(()=>{if(active)setCity(null);});
    return ()=>{active=false;};
  },[stage,city]);
  const results=stage==='place'&&!dismissed?searchCity(city,placeName,currentFeed):[];
  const feeds=placement(placeName,choices);
  if(choices.district===undefined&&!feeds.district)feeds.district=districtFor(city,point);
  const sameAddress=confirmedPlace.current===placeName.trim();
  const pin=sameAddress?point:findPoint(city,placeName);
  const theme=selectedTheme(title,category);
  const [busy,setBusy] = useState(false);
  const [error,setError]=useState(()=>seed.conflict?formWarning('conflict'):
    seed.error?formWarning(seed.errorCode):null);
  const [conflict,setConflict]=useState(seed.conflict);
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
      if(editPlace){
        setPlaceName(editPlace.value);
        if(!editPlace.manual)manual.current.delete('place');
        setStage(editPlace.stage);
        setEditPlace(null);
        return;
      }
      setStage(stages[stages.indexOf(stage)-1]);
    }:null;
    return ()=>{backRef.current=null;};
  },[stage,canGoBack,busy,backRef,conflict,editPlace]);
  useLayoutEffect(()=>{
    if(hidden)return;
    const form=formRef.current,body=list.current;
    if(review){
      body.scrollTop=0;
      form.closest('#side')?.focus({preventScroll:true});
      return;
    }
    const active=stage==='schedule'?form.querySelector('.schedule-row'):form.elements[stage];
    active?.focus({preventScroll:true});
    if(stage==='place'&&editPlace)active?.select();
    // Если клавиатура оставила совсем мало высоты, сохраняем в поле зрения
    // последнюю заполненную строку над панелью ввода.
    let pinned=true;
    const remember=()=>{pinned=body.scrollHeight-body.scrollTop-body.clientHeight<=1;};
    const reveal=()=>{
      if(!pinned||!form.querySelector('.creation-entry')?.contains(document.activeElement))return;
      revealPlace(body);
    };
    body.addEventListener('scroll',remember);
    const resize=new ResizeObserver(reveal);
    resize.observe(body);
    reveal();
    return ()=>{resize.disconnect();body.removeEventListener('scroll',remember);};
  },[stage,hidden]);
  useLayoutEffect(()=>{
    if(stage!=='place'||document.activeElement!==formRef.current.elements.place)return;
    revealPlace(list.current);
  },[stage,placeName,suggestion,dismissed,city]);
  function startPlaceEdit(){
    setEditPlace({stage,value:placeName,manual:manual.current.has('place')});
    setError(null);
    setSuggestion(-1);
    setDismissed(false);
    setStage('place');
  }
  function pickResult(row){
    if(!row.street){finishPlace(row.value,row.point);return;}
    changePlace(row.value+', ');
    formRef.current.elements.place?.focus({preventScroll:true});
  }
  function finishPlace(value,location){
    if(/(?:^|[\s,;])(?:кв(?:артира)?|комн(?:ата)?|каб(?:инет)?|подъезд|этаж)\.?\s*№?\s*\d/iu.test(value)){
      setError({message:'Номер помещения укажи на следующем шаге. Здесь адрес виден всем.',emoji:'📍'});
      return;
    }
    const changed=confirmedPlace.current!==value.trim();
    if(!title.trim()){
      changePlace(value);
      formRef.current.elements.title?.focus();
      setError(formWarning('title'));
      return;
    }
    manual.current.add('place');
    if(changed){
      setChoices({});
      setDirections({});
    }
    setPoint(normalizePoint(location===undefined?(changed?findPoint(city,value):point):location));
    confirmedPlace.current=value.trim();
    setPlaceName(value.trim());
    setDismissed(false);
    setSuggestion(-1);
    setError(null);
    setPendingPhoto(false);
    if(stage==='place')setStage(editPlace?.stage||'schedule');
    setEditPlace(null);
  }
  function placeKeys(event){
    if(event.nativeEvent.isComposing)return;
    if(dismissed&&['ArrowDown','ArrowUp'].includes(event.key)){
      setDismissed(false);
      return;
    }
    if(!results.length)return;
    if(['ArrowDown','ArrowUp'].includes(event.key)){
      event.preventDefault();
      const step=event.key==='ArrowDown'?1:-1;
      setSuggestion(i=>i<0?(step>0?0:results.length-1):(i+step+results.length)%results.length);
    }else if(event.key==='Enter'&&results[suggestion]){
      event.preventDefault();
      event.stopPropagation();
      pickResult(results[suggestion]);
    }else if(event.key==='Escape'){
      setDismissed(true);
      event.preventDefault();
      event.stopPropagation();
      setSuggestion(-1);
    }
  }
  function changePlace(value){
    setDismissed(false);
    setSuggestion(-1);
    manual.current.add('place');
    setPlaceName(value);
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
      fields[issue]?.focus();
      setError(formWarning(issue));
      return;
    }
    if(stage==='place'){
      finishPlace(placeName);return;
    }
    if(!normalizeDirections(directions)){setError(formWarning('fields'));return;}
    if(review){
      if(event.nativeEvent.submitter)create();
      return;
    }
    setPendingPhoto(false);
    setError(null);
    setStage(stages[stages.indexOf(stage)+1]);
  }
  function onKeyDown(event){
    if(event.key!=='Enter'||event.nativeEvent.isComposing||event.target.tagName!=='INPUT')return;
    const input=event.target;
    if(input.type!=='text'||input.closest('.creation-entry'))return;
    event.preventDefault();
    const fields=formRef.current.elements;
    const next={title:'place',entrance:'floor',floor:'room',room:'date'};
    fields[next[input.name]]?.focus();
  }
  function suggest(text){
    setTitle(text);
    const found=parseMessage(text);
    const free=key=>!manual.current.has(key);
    if(free('time'))setTime(found.time||'');
    if(free('date'))setDate(found.date||'');
    if(free('place')){setPlaceName(found.place||'');setSuggestion(-1);setDismissed(false);}
  }
  async function create() {
    setBusy(true);
    setError(null);
    try {
      const details=meetingSubmission({title:title.trim(),date,time,place:placeName.trim(),image:photo});
      await publish({...details,theme,...feeds,point,...directions});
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
  function direction(name,label,maxLength){
    return <FloatingField name={name} label={label} maxLength={maxLength} type="text" autoComplete="off"
      aria-describedby="directions-access" enterKeyHint="next" value={directions[name]||''}
      onChange={e=>setDirections({...directions,[name]:e.target.value})}/>;
  }
  const attached=!!photo&&!pendingPhoto;
  return <form id="form" data-stage={stage} data-conflict={!!conflict} aria-busy={busy} hidden={hidden} ref={formRef}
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
        {review&&!photo&&!busy&&!error&&!conflict&&!seed.draftId&&<PhotoHint/>}
        {attached&&<button type="button" className="remove-photo" aria-label="Убрать фото"
          disabled={busy||!!conflict} onClick={clearPhoto}>
          <Glyph name="close" size={16}/>
        </button>}
      </div>
      {stage!=='title'&&<fieldset disabled={busy||!!conflict}>
        <FloatingField name="title" label="Что будем делать?" required maxLength={90} enterKeyHint="next"
          value={title} onChange={e=>suggest(e.target.value)}/>
        {stage!=='place'&&<PlaceSummary value={placeName} edit={startPlaceEdit}/>}
        {stage!=='place'&&<div className="address-extra">
          <div className="pair">{direction('entrance','Подъезд',12)}{direction('floor','Этаж',12)}</div>
          {direction('room','Квартира, комната или кабинет',40)}
          <small id="directions-access">Подъезд, этаж и номер помещения видны только тебе и участникам</small>
        </div>}
        {review&&schedule}
      </fieldset>}
      {stage!=='title'&&!conflict&&<div className="creation-tags">
        <CategoryPicker value={theme} select={setCategory} disabled={busy} opening={()=>setError(null)}/>
        <MapPicker value={placeName} point={pin} confirmed={sameAddress} choose={finishPlace} disabled={busy}/>
        {stage!=='place'&&point&&<button type="button" className="remove-pin" disabled={busy}
          onClick={()=>setPoint(null)} aria-label="Убрать точку с карты"><Glyph name="close" size={18}/></button>}
      </div>}
      {stage==='place'&&<PlaceSuggestions city={city} options={results} active={suggestion} pick={pickResult} disabled={busy}/>}
      {stage==='place'&&city===null&&<div className="city-sources" role="status">
        Адреса не загрузились. Можно ввести вручную.
        <button type="button" onClick={()=>setCity(undefined)}>Повторить</button>
      </div>}
      {(stage==='schedule'||review)&&!conflict&&<LocationFeeds values={feeds} feed={currentFeed}
        disabled={busy} choose={(key,value)=>{setChoices(prev=>({...prev,[key]:value}));setError(null);}}/>}
      {review&&emailEnabled&&<PublicationNote/>}
    </div>
    <ActionBar className={'form-actions create-actions'+(review?'':' creation-entry')}>
      {error&&<Notification {...error} onDismiss={()=>setError(null)}/>}
      {conflict&&<div className="draft-conflict">
        <Button fullWidth endIcon={<Glyph name="arrow-right" size={24}/>}
          onClick={()=>window.open('/#meeting-'+encodeURIComponent(conflict.id),'_blank','noopener,noreferrer')}>Открыть публикацию</Button>
        <Button fullWidth family="neutral" disabled={busy} onClick={discardConflict}>Отменить правки</Button>
      </div>}
      {!review&&<EntryRow busy={busy} ready={ready} photo={pendingPhoto?photo:''} attached={attached} removePhoto={clearPhoto}
        nextLabel={stage==='title'?'Указать место':stage==='place'&&editPlace?.stage!=='review'?'Выбрать дату и время':'Проверить встречу'}
        choosePhoto={()=>{fromEntry.current=true;fileInput.current.click();}}>
        {stage==='title'?<input name="title" id="event-title" value={title} onChange={e=>suggest(e.target.value)}
          required maxLength={90} enterKeyHint="next" aria-label="Что будем делать?" placeholder="Что будем делать?"/>:
          stage==='place'?<input name="place" id="event-place" value={placeName} onChange={e=>changePlace(e.target.value)}
            autoComplete="off" role="combobox" aria-autocomplete="list" aria-expanded={!!results.length}
            aria-controls={results.length?'place-suggestions':undefined} onKeyDown={placeKeys}
            aria-activedescendant={results[suggestion]?'suggestion-'+suggestion:undefined}
            required maxLength={120} enterKeyHint="next" aria-label="Улица и дом" placeholder="Улица и дом"/>:schedule}
      </EntryRow>}
      {review&&!conflict&&<Button className="primary-pill" type="submit" disabled={error?.disabled} loading={busy} startIcon={<Glyph name="check" size={24}/>}>
        {draftOnly?'Сохранить черновик':'Опубликовать'}
      </Button>}
    </ActionBar>
  </form>;
}
