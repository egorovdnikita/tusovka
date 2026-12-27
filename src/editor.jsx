import {Glyph} from './person.jsx';
import {photoSource} from '../src/artwork.mjs';
import {api, staticDemo} from '../src/api.mjs';
import {boardLastDate} from '../src/validation.mjs';
import {createElement, useRef, useState, Button} from '../vendor/ui.js';
import {parseMessage} from '../src/experience.mjs';
import {freePlan, designs, activeUntil} from '../src/promotion.mjs';
import {resizePhoto, themes, detectTheme, yakutskNow, groupLink} from '../src/meetings.mjs';
import {board, designOf, Action, RoundButton, FloatingField} from './ui.jsx';
import {Cover} from './cards.jsx';
import {Studio} from './studio.jsx';
import {BotComposer} from './sharing.jsx';

function ScheduleField({type,label,value,onChange,...props}) {
  const isDate=type==='date';
  return <div className={'float-field schedule-control'+(value?' filled':'')}>
    <input name={type} id={'event-'+type} type={type} required value={value}
      onClick={e=>{if(e.detail && e.currentTarget.showPicker)try{e.currentTarget.showPicker();}catch{}}}
      onChange={e=>onChange(e.target.value)} {...props}/>
    <label htmlFor={'event-'+type}>{label}</label>
    <span className="schedule-value" aria-hidden="true">{isDate?value.split('-').reverse().join('.'):value}</span>
  </div>;
}

export function Editor({publish,now,hidden,seed={}}) {
  const [title,setTitle]=useState(seed.title||'');
  const [description,setDescription]=useState(seed.description||'');
  const [group,setGroup]=useState(seed.group||'');
  const [expanded,expand]=useState(!!(seed.description||seed.group||seed.host));
  const [bot,showBot]=useState(false);
  const manual=useRef(new Set(seed.repeat||seed.original?['date','time','place']:[]));
  const [showStudio,setShowStudio]=useState(false);
  const free=!staticDemo&&(!board||api.promotionMode==='free')&&!api.moderator;
  const [choice,setChoice]=useState(()=>({
    design:designOf(seed.original||{}),
    hours:seed.original&&activeUntil(seed.original,now)?seed.original.promotedHours||0:0
  }));
  const formRef=useRef();
  const [placeName,setPlaceName] = useState(seed.place||'');
  const [listed,setListed] = useState(!!seed.listed);
  // null оставляет обложку на сервере, пустая строка удаляет её.
  const [photo,setPhoto] = useState(board&&seed.original?.photo?null:seed.image||'');
  const keepPhoto=photo===null;
  const [coverId,setCoverId]=useState(seed.coverId);
  const source=board?photo:photoSource({image:photo,coverId});
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const fileInput = useRef();
  const [next] = useState(()=>new Date(Date.parse(yakutskNow()+'Z')+7200000).toISOString());
  const [date,setDate]=useState(seed.date||next.slice(0,10));
  const [time,setTime]=useState(seed.time||next.slice(11,13)+':00');
  const draft={photo:keepPhoto?seed.original.photo:undefined,savedCover:keepPhoto?seed.original:undefined,
    description,coverId,theme:detectTheme(title,description),title:title.trim()||'Название встречи',image:photo,place:placeName.trim()||'Место встречи',listed,
    date:date||next.slice(0,10),time:time||next.slice(11,13)+':00'};

  const appearance={design:choice.design,...(choice.renew&&{renew:true}),hours:freePlan(draft,choice,now,seed.original).hours};
  const styleLabel=[appearance.design!=='plain'&&designs[appearance.design],
    appearance.hours&&'Топ до '+appearance.hours+' ч'].filter(Boolean).join(' · ');

  function suggest(text){
    setTitle(text);
    const found=parseMessage(text);
    const free=key=>!manual.current.has(key);
    if(free('time'))setTime(found.time||next.slice(11,13)+':00');
    if(free('date'))setDate(found.date||next.slice(0,10));
    if(free('place'))setPlaceName(found.place||'');
  }
  function importMessage(message){
    showBot(false);
    setTitle(message.title);
    if(message.description)setDescription(message.description);
    if(message.group)setGroup(message.group);
    if(message.date)setDate(message.date);
    if(message.time)setTime(message.time);
    if(message.place)setPlaceName(message.place);
    manual.current=new Set(['date','time','place']);
    for(const f of formRef.current.elements)f.setCustomValidity('');
  }
  async function selectPhoto(e) {
    const file = e.target.files[0];
    if (staticDemo || !file) return;
    e.target.value = '';
    setBusy(true);
    setError('');
    if(file.size>12*1024*1024){setError('Выберите фото до 12 МБ.');setBusy(false);return;}
    try {setPhoto(await (board?api.thumbnail(file):resizePhoto(file)));setCoverId(undefined);}
    catch {setError('Не удалось открыть фото. Выберите JPEG, PNG, WebP или AVIF.');}
    finally {setBusy(false);}
  }
  async function create() {
    if (staticDemo || busy || !formRef.current) return;
    const form=formRef.current,fields=form.elements;
    const value = name=>fields[name].value.trim();
    const title = value('title'), place = value('place'), date = value('date'), time = value('time');
    const group = groupLink(value('group')), description = value('description');
    if (!title) fields.title.setCustomValidity('Укажите название встречи.');
    if (!place) fields.place.setCustomValidity('Укажите место встречи.');
    if (date+'T'+time <= yakutskNow()) fields.time.setCustomValidity('Выберите будущее время.');
    if (value('group').length>350) fields.group.setCustomValidity('Ссылка не должна превышать 350 знаков.');
    if (group===null) fields.group.setCustomValidity('Укажите ссылку на группу t.me или chat.whatsapp.com.');
    if(group===null&&!expanded){expand(true);setError('Проверьте ссылку на группу.');return;}
    if (!form.reportValidity()) return;
    setBusy(true);
    setError('');
    try {
      await publish({title,date,time,place,group,listed,description,image:photo,coverId,host:value('host'),
        ...(free&&(styleLabel||seed.original?.design)&&{appearance})},seed.original);
    } catch(error) {
      setError(error.message);
    } finally {setBusy(false);}
  }
  return <form id="form" aria-busy={busy} hidden={hidden} ref={formRef} onSubmit={e=>{e.preventDefault();create();}} onInput={e=>{
    for (const field of e.currentTarget.elements) field.setCustomValidity('');
  }}>
    {!staticDemo && <input type="file" name="photo" ref={fileInput} hidden accept="image/jpeg,image/png,image/webp,image/avif" onChange={selectPhoto}/>}
    <div className="upload" data-picture={!!(keepPhoto||source)}>
      {keepPhoto?<Cover item={seed.original}/>:source && <img src={source} alt="Предпросмотр фото"/>}
      {!staticDemo ? <Button family="neutral" size="s" className="glass" loading={busy}
        aria-label={keepPhoto||source?'Заменить фото':'Добавить фото'} onClick={()=>fileInput.current.click()}><Glyph name="add" size={24}/></Button> : <small>Загрузка фото недоступна</small>}
      {(keepPhoto||source) && <RoundButton className="glass" name="close" label="Убрать фото" disabled={busy} onClick={()=>{setPhoto('');setCoverId(undefined)}}/>}
      {!keepPhoto&&!source&&title.trim()&&placeName.trim()&&<span className="photo-tip">Можешь ещё фото добавить</span>}
    </div>
    <fieldset>
      <div className="title-field">
        <FloatingField name="title" label="Что будем делать?" required maxLength={90}
          value={title} onChange={e=>suggest(e.target.value)}/>
      </div>
      <FloatingField name="place" label="Где встречаемся?" required maxLength={120}
        value={placeName} onChange={e=>{manual.current.add('place');setPlaceName(e.target.value);}}/>
      <div className="pair">
        <ScheduleField label="Дата" type="date" value={date} min={yakutskNow().slice(0,10)} max={board?boardLastDate(Date.now()):'9999-12-31'}
          onChange={value=>{manual.current.add('date');setDate(value);}}/>
        <ScheduleField label="Время" type="time" value={time}
          onChange={value=>{manual.current.add('time');setTime(value);}}/>
      </div>
    </fieldset>
    <button type="button" className="extras-button" aria-expanded={expanded} onClick={()=>expand(!expanded)}>
      Подробности и оформление <Glyph name="alt-arrow-down" size={18}/>
    </button>
    <fieldset hidden={!expanded} className="event-extra">
      <button type="button" className="text-btn" onClick={()=>showBot(true)}>Заполнить из Telegram</button>
      <small>Категория · {themes[detectTheme(title,description)]}</small>
      <FloatingField name="group" label="Ссылка на группу · необязательно" title="Telegram или WhatsApp" value={group} onChange={e=>setGroup(e.target.value)}
        inputMode="url" autoComplete="off" maxLength={350}/>
      <FloatingField multiline name="description" label="Описание" value={description} onChange={e=>setDescription(e.target.value)} maxLength={1200}/>
      <FloatingField name="host" label="Организатор" defaultValue={seed.host||''} maxLength={50}/>
      <Action type="button" className="action highlight-action" aria-haspopup="dialog" disabled={busy}
        onClick={()=>setShowStudio(true)}>{free?styleLabel||'Оформить встречу':'Предпросмотр оформления'}</Action>
      {board&&<small>Фото 256 × 256. Загружайте только свои снимки. Встречу можно запланировать на 90 дней вперёд.</small>}
    </fieldset>
    <label className="toggle">
      <span>{staticDemo?'Предпросмотр в общей ленте':'Показать в общей ленте'}</span>
      <input name="listed" type="checkbox" role="switch" checked={listed} onChange={e=>{setListed(e.target.checked);}}/>
    </label>
    <small>{staticDemo?'Переключатель меняет только предпросмотр.':board?(listed?'Сведения о встрече увидят все посетители. Не публикуйте личные данные.':'Закрытая встреча видна только в этом браузере.'):listed?'Встреча появится в ленте на этом компьютере.':'Только для этой сессии. Доступ исчезнет после очистки cookie или через 30 дней с начала сессии.'} Время по Якутску.</small>
    <div className="bar create-actions">
      {error && <p className="form-error" role="alert">{error}</p>}
      {staticDemo && <small role="status">Демо без публикации. Введённые данные исчезнут при закрытии формы.</small>}
      <Action type="submit" disabled={busy||staticDemo}>{staticDemo?'Сохранение недоступно':busy?'Обработка…':seed.original?'Сохранить изменения':listed?'Опубликовать':'Сохранить для себя'}</Action>
    </div>
    {bot && <BotComposer close={()=>showBot(false)} apply={importMessage}/>}
    {showStudio && <Studio item={draft} previous={seed.original} initial={appearance} apply={free?setChoice:null} now={now} close={()=>setShowStudio(false)}/>}
  </form>;
}
