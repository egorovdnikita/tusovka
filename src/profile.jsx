import {createElement, useEffect, useRef, useState, Button} from '../vendor/ui.js';
import {faces, demoDigits, avatarPhoto, saveProfile, clearProfile} from './identity.js';
import {Glyph, Avatar} from './person.jsx';
import {FloatingField} from './ui.jsx';
import {Meeting} from './cards.jsx';
import {ended} from '../src/experience.mjs';

function CodePreview({back}){
  const [code,setCode]=useState(''),[seconds,setSeconds]=useState(48),[notice,setNotice]=useState('');
  const input=useRef();
  useEffect(()=>{
    const timer=setInterval(()=>setSeconds(n=>Math.max(0,n-1)),1000);
    return ()=>clearInterval(timer);
  },[]);
  function submit(e){
    e.preventDefault();
    if(code!=='1234'){setNotice('Код не подошёл. Попробуйте ещё раз.');input.current.select();return;}
    back('Демо пройдено. Телефон не привязан.');
  }
  return <form className="code-preview" onSubmit={submit}>
    <p>Демо · СМС не отправляется. Введите 1234.</p>
    <label className="code-boxes">
      {[0,1,2,3].map(i=><span key={i} data-focus={i===Math.min(3,code.length)}>{code[i]}</span>)}
      <input aria-label="Код из СМС" autoFocus ref={input} type="text" autoComplete="off" inputMode="numeric"
        value={code} onChange={e=>{setCode(e.target.value.replace(/\D/g,'').slice(0,4));setNotice('');}}/>
    </label>
    <Button type="button" family="neutral" className="soft-pill" disabled={seconds>0}
      onClick={()=>{setSeconds(48);setCode('');setNotice('Демо-код — 1234');input.current.focus();}}>
      {seconds?'Запросить новый через 00:'+String(seconds).padStart(2,'0'):'Запросить новый код'}</Button>
    <p role="status">{notice}</p>
    <Button type="submit" family="static" className="primary-pill" disabled={code.length!==4} startIcon={<Glyph name="check"/>}>Продолжить</Button>
  </form>;
}

function ProfileForm({initial,finish,setStep,step}){
  const [name,setName]=useState(initial?.name||''),[emoji,setEmoji]=useState(initial?.emoji||faces[0]);
  const [photo,setPhoto]=useState(initial?.photo||''),[busy,setBusy]=useState(false);
  const [phone,setPhone]=useState('');
  const [notice,inform]=useState(''),picker=useRef();
  async function choose(e){
    const file=e.target.files[0];
    if(!file)return;
    e.target.value='';
    setBusy(true);
    try{setPhoto(await avatarPhoto(file));inform('');}
    catch{inform('Не удалось загрузить фото. Выберите JPG, PNG или WebP до 12 МБ.');}
    finally{setBusy(false);}
  }
  function submit(e){
    e.preventDefault();
    if(phone){
      if(phone.length===10)setStep('code');
      else inform('Введите 10 цифр или оставьте поле пустым.');
      return;
    }
    try{finish(saveProfile({name,emoji,photo}));}catch(error){inform(error.message);}
  }
  if(step==='code')return <CodePreview back={message=>{setPhone('');setStep('edit');inform(message);}}/>;
  return <form className="profile-form" onSubmit={submit}>
    <Avatar person={{emoji,photo}} large/>
    <input ref={picker} type="file" hidden accept="image/jpeg,image/png,image/webp,image/avif" onChange={choose}/>
    <Button className="soft-pill" family="neutral" type="button" disabled={busy} startIcon={<Glyph name={photo?'pen':'add'} size={18}/>}
      onClick={()=>picker.current.click()}>{photo?'Изменить фото':'Добавить фото'}</Button>
    <div className="face-options" role="group" aria-label="Аватар">
      {faces.map(face=><button key={face} type="button" disabled={busy} aria-pressed={emoji===face}
        onClick={()=>{setEmoji(face);setPhoto('');}}>{face}</button>)}
    </div>
    <FloatingField name="nickname" label={initial?'Меня зовут':'Как тебя зовут?'} autoComplete="nickname"
      maxLength={40} required value={name} onChange={e=>setName(e.target.value)}/>
    <div className="phone-demo">
      <label>+7<input type="tel" inputMode="numeric" autoComplete="off" aria-label="Телефон для демо" placeholder="___ ___ __ __"
        value={phone} onChange={e=>{setPhone(demoDigits(e.target.value));inform('');}}/></label>
      <button type="button" onClick={()=>{setPhone(phone?'':'0000000000');inform('');}}>{phone?'Очистить':'Демо-номер'}</button>
    </div>
    <p className="profile-note" role="status">{notice||(phone?'Демо входа без отправки СМС. Номер не сохраняется.':'Телефон необязателен. Имя и фото останутся в этом браузере.')}</p>
    <Button family="static" className="primary-pill" type="submit" disabled={busy||(!phone&&!name.trim())}
      endIcon={<Glyph name="arrow-right"/>}>{phone?'Проверить вход · демо':initial?'Сохранить':'Продолжить'}</Button>
  </form>;
}

export function Profile({profile,update,created,go,createMeeting,notify,now,step,setStep,logout,signedIn,status,showExamples,toggleExamples}){
  const [options,show]=useState(false);
  if(step!=='view')return <ProfileForm initial={profile} step={step} setStep={setStep}
    finish={next=>{update(next);setStep('view');notify(profile?'Профиль обновлён':'Профиль создан');}}/>;
  return <section className="profile-body">
    <button type="button" className="profile-options" aria-label="Настройки профиля" aria-expanded={options} onClick={()=>show(!options)}>
      <Glyph name="menu-dots" size={24}/>
    </button>
    <Avatar person={profile} large/>
    <h3>{profile?.name||'Гость'}</h3>
    <button className="profile-phone" type="button" onClick={()=>setStep('edit')}>Телефон не привязан</button>
    <Button className="soft-pill" family="neutral" startIcon={<Glyph name="pen" size={18}/>}
      onClick={()=>setStep('edit')}>{profile?'Изменить профиль':'Создать профиль'}</Button>
    {options&&<div className="profile-settings">
      <button type="button" onClick={toggleExamples}>{showExamples?'Скрыть примеры':'Показать примеры'}</button>
      <a href={new URL('../credits.html',import.meta.url).href}>Лицензии</a>
      {profile&&<button type="button" onClick={()=>{
        if(!confirm('Удалить имя и аватар из этого браузера? Встречи сохранятся.'))return;
        try{clearProfile();update(null);show(false);}catch{notify('Хранилище браузера недоступно.');}
      }}>Удалить локальный профиль</button>}
      {signedIn&&<button type="button" onClick={logout}>Завершить доступ к встречам</button>}
    </div>}
    <div className="profile-meetings">
      {status&&<p role="status">{status}</p>}
      {created.map(item=><div key={item.id} className="profile-event">
        {(!item.listed||ended(item,now))&&<small>{!item.listed?'Только для меня':'Завершена'}</small>}
        <Meeting item={item} go={go} own/>
      </div>)}
      {!status&&!created.length&&<p>Здесь появятся ваши встречи</p>}
    </div>
    <p className="profile-note">Доступ к встречам хранится в браузере до 14 дней после последней встречи. Очистка данных сайта прервёт доступ.</p>
    <Button family="static" className="primary-pill" startIcon={<Glyph name="add"/>} onClick={createMeeting}>Создать</Button>
  </section>;
}
