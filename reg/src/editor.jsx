import {Glyph} from './person.jsx';
import {enabled as emailEnabled} from './email.jsx';
import {photoSource} from '../src/artwork.mjs';
import {staticDemo} from '../src/api.mjs';
import {boardLastDate} from '../src/validation.mjs';
import {createElement, useRef, useState, useLayoutEffect} from '../vendor/ui.js';
import {parseMessage,meetingSubmission} from '../src/experience.mjs';
import {yakutskNow} from '../src/meetings.mjs';
import {board, Action, FloatingField} from './ui.jsx';
import {MeetingPhotoInput} from './meeting-photo-input.jsx';
import {EntryRow,useCreationViewport} from './create-button.jsx';
import {stages,firstStage,canAdvance} from './creation.js';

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

export function Editor({publish,discardConflict,hidden,seed={},backRef}) {
  useCreationViewport();
  const [stage,setStage]=useState(()=>firstStage(seed));
  const review=stage==='review';
  const draftOnly=board&&!emailEnabled;
  const [pendingPhoto,setPendingPhoto]=useState(false);
  const list=useRef();
  const [title,setTitle]=useState(seed.title||'');
  const manual=useRef(new Set(seed.draftId?['date','time','place']:[]));
  const formRef=useRef();
  const [placeName,setPlaceName] = useState(seed.place||'');
  // null оставляет обложку на сервере, пустая строка удаляет её.
  const [photo,setPhoto] = useState(seed.image||'');
  const [coverId,setCoverId]=useState(seed.coverId);
  const source=board?photo:photoSource({image:photo,coverId});
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(seed.error||'');
  const [conflict,setConflict]=useState(seed.conflict);
  const fileInput = useRef(),fromEntry=useRef(false);
  const [date,setDate]=useState(seed.date||'');
  const [time,setTime]=useState(seed.time||'');
  const ready=canAdvance(stage,{title,place:placeName,date,time});
  const canGoBack=stage!=='title';
  useLayoutEffect(()=>{
    backRef.current=canGoBack?()=>{
      if(busy)return;
      setError('');
      setPendingPhoto(false);
      setStage(stages[stages.indexOf(stage)-1]);
    }:null;
    return ()=>{backRef.current=null;};
  },[stage,canGoBack,busy,backRef]);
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
    // Если клавиатура оставила совсем мало высоты, сохраняем в поле зрения
    // последнюю заполненную строку над панелью ввода.
    const reveal=()=>{
      if(form.querySelector('.creation-entry')?.contains(document.activeElement))body.scrollTop=body.scrollHeight;
    };
    const resize=new ResizeObserver(reveal);
    resize.observe(body);
    reveal();
    return ()=>resize.disconnect();
  },[stage,hidden]);
  function changePlace(event){
    manual.current.add('place');
    setPlaceName(event.target.value);
  }
  function clearPhoto(){
    setPhoto('');setCoverId(undefined);setPendingPhoto(false);setError('');
  }
  function submit(event){
    event.preventDefault();
    if(busy)return;
    const form=event.currentTarget,fields=form.elements;
    if(review){
      if(ready&&event.nativeEvent.submitter)create();
      return;
    }
    if(!ready){
      const missing=!title.trim()?'title':!placeName.trim()?'place':!date?'date':'time';
      fields[missing]?.focus();
      return;
    }
    if(stage==='schedule'&&date+'T'+time<=yakutskNow())fields.time.setCustomValidity('Выберите будущее время.');
    if(!form.reportValidity())return;
    setPendingPhoto(false);
    setError('');
    setStage(stages[stages.indexOf(stage)+1]);
  }
  function onKeyDown(event){
    if(event.key!=='Enter'||event.nativeEvent.isComposing||event.target.tagName!=='INPUT')return;
    const input=event.target;
    if(input.type!=='text'||input.closest('.creation-entry'))return;
    event.preventDefault();
    const fields=formRef.current.elements;
    if(input.name==='title')fields.place?.focus();
    else fields.date?.focus();
  }
  function suggest(text){
    setTitle(text);
    const found=parseMessage(text);
    const free=key=>!manual.current.has(key);
    if(free('time'))setTime(found.time||'');
    if(free('date'))setDate(found.date||'');
    if(free('place'))setPlaceName(found.place||'');
  }
  async function create() {
    if (staticDemo || busy || !formRef.current) return;
    const form=formRef.current,fields=form.elements;
    const value = name=>fields[name].value.trim();
    const title = value('title'), place = value('place'), date = value('date'), time = value('time');
    if (!title) fields.title.setCustomValidity('Укажите название встречи.');
    if (!place) fields.place.setCustomValidity('Укажите место встречи.');
    if (date+'T'+time <= yakutskNow()) fields.time.setCustomValidity('Выберите будущее время.');
    if (!form.reportValidity()) return;
    setBusy(true);
    setError('');
    try {
      await publish(meetingSubmission({title,date,time,place,image:photo,coverId}));
    } catch(error) {
      setError(error.message);
      setConflict(error.conflict);
    } finally {setBusy(false);}
  }
  const schedule=<div className={review?'pair':'schedule-row'} role="group" aria-label="Дата и время" tabIndex={review?undefined:-1}>
    <ScheduleField label="Дата" type="date" compact={!review} value={date} min={yakutskNow().slice(0,10)} max={board?boardLastDate(Date.now()):'9999-12-31'}
      onChange={value=>{manual.current.add('date');setDate(value);}}/>
    <ScheduleField label="Время" type="time" compact={!review} value={time}
      onChange={value=>{manual.current.add('time');setTime(value);}}/>
  </div>;
  const attached=!!source&&!pendingPhoto;
  return <form id="form" data-stage={stage} aria-busy={busy} hidden={hidden} ref={formRef} onSubmit={submit} onKeyDown={onKeyDown} onInput={e=>{
    for (const field of e.currentTarget.elements) field.setCustomValidity('');
  }}>
    {!staticDemo && <MeetingPhotoInput inputRef={fileInput} busy={busy} setBusy={setBusy} setError={setError}
      onPhoto={image=>{setPhoto(image);setCoverId(undefined);setPendingPhoto(fromEntry.current);}}/>}
    <div className="creation-fields" ref={list}>
      <div className="upload" data-picture={attached}>
        {attached && <img src={source} alt="Предпросмотр фото"/>}
        {!staticDemo ? <button type="button" className="choose-photo" disabled={busy}
          aria-label={attached?'Заменить фото':'Добавить фото'} onClick={()=>{fromEntry.current=false;fileInput.current.click();}}>
          {!attached&&<Glyph name="add" size={24}/>}
        </button> : <small>Загрузка фото недоступна</small>}
        {attached&&<button type="button" className="remove-photo" aria-label="Убрать фото"
          disabled={busy} onClick={clearPhoto}>
          <Glyph name="add" size={24}/>
        </button>}
        {!staticDemo&&review&&!attached&&ready&&<span className="photo-tip">Можешь еще фото добавить</span>}
      </div>
      {stage!=='title'&&<fieldset>
        <FloatingField name="title" label="Что будем делать?" required maxLength={90} enterKeyHint="next"
          value={title} onChange={e=>suggest(e.target.value)}/>
        {stage!=='place'&&<FloatingField name="place" label="Где встречаемся?" required maxLength={120}
          value={placeName} onChange={changePlace} enterKeyHint="next"/>}
        {review&&schedule}
      </fieldset>}
      {review&&emailEnabled&&<p className="legal-note">Встречу, имя и аватар увидят все. Не указывай личные адреса и чужие данные. <a href="/requisites.html#rules" target="_blank" rel="noopener noreferrer">Правила</a> · <a href="/requisites.html#distribution" target="_blank" rel="noopener noreferrer">Формы согласий</a></p>}
    </div>
    <div className={'bar create-actions'+(review?'':' creation-entry')}>
      {error&&<div className="form-error" role="alert">{error}
        {conflict&&<div className="draft-conflict">
          <a href={'/#meeting-'+conflict.id} target="_blank" rel="noopener noreferrer">Открыть публикацию</a>
          <button type="button" disabled={busy} onClick={discardConflict}>Отменить правки</button>
        </div>}
      </div>}
      {staticDemo&&<small role="status">Демо без публикации. Введённые данные исчезнут при закрытии формы.</small>}
      {!review&&<EntryRow busy={busy} ready={ready} photo={pendingPhoto?source:''} removePhoto={clearPhoto}
        nextLabel={stage==='title'?'Указать место':stage==='place'?'Выбрать дату и время':'Проверить встречу'}
        choosePhoto={attached?undefined:()=>{fromEntry.current=true;fileInput.current.click();}}>
        {stage==='title'?<input name="title" id="event-title" value={title} onChange={e=>suggest(e.target.value)}
          required maxLength={90} enterKeyHint="next" aria-label="Что будем делать?" placeholder="Что будем делать?"/>:
          stage==='place'?<input name="place" id="event-place" value={placeName} onChange={changePlace}
            required maxLength={120} enterKeyHint="next" aria-label="Где встречаемся?" placeholder="Где встречаемся?"/>:schedule}
      </EntryRow>}
      {review&&(ready||staticDemo)&&<Action type="submit" disabled={busy||staticDemo} startIcon={<Glyph name="check" size={24}/>}>
        {staticDemo?'Сохранение недоступно':busy?'Обработка…':draftOnly?'Сохранить черновик':'Опубликовать'}
      </Action>}
    </div>
  </form>;
}
