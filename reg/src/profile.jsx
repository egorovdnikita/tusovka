import {createElement, useEffect, useLayoutEffect, useRef, useState, Button} from '../vendor/ui.js';
import {guestEmoji, avatarPhoto, saveProfile} from './identity.js';
import {Glyph, Avatar} from './person.jsx';
import {normalizeEmail,supportedEmail,providerError,providerHint} from './email-address.js';
import {enabled} from './email.jsx';
import {PersonalData} from './personal-data.jsx';
import {AvatarEditor} from './avatar-editor.jsx';
import {FloatingField} from './ui.jsx';
import {CreateButton,useCreationViewport} from './create-button.jsx';
import {Meeting} from './cards.jsx';
import {ended} from '../src/experience.mjs';

function DocumentLink({id,children}){
  return <a href={'/requisites.html#'+id} target="_blank" rel="noopener noreferrer">{children}</a>;
}

function ProfileForm({initial,finish,account,setStep,step}){
  const [name,setName]=useState(initial?.name||''),[emoji,setEmoji]=useState(()=>initial?.emoji||guestEmoji());
  const [photo,setPhoto]=useState(initial?.photo||''),[busy,setBusy]=useState(false);
  const original=useRef(initial).current;
  const [syncPhoto,setSyncPhoto]=useState(initial?.syncedPhoto===true);
  const [publicPhoto,setPublicPhoto]=useState(initial?.publicPhoto===true);
  const [address,setAddress]=useState('');
  const email=normalizeEmail(address);
  const unsupported=!!email&&!supportedEmail(email);
  const [agreement,setAgreement]=useState(false),[privacy,setPrivacy]=useState(false);
  function clearConsent(){setAgreement(false);setPrivacy(false);}
  const [challenge,setChallenge]=useState(null),[code,setCode]=useState('');
  const [until,setUntil]=useState(0),[seconds,tick]=useState(0);
  const [notice,inform]=useState(''),input=useRef();
  const active=useRef(0),running=useRef(false);
  const local=step==='edit',login=step==='email',confirm=step==='code';
  const registration=!local&&!initial&&(step==='account'||!!name.trim());
  const missingConsent=registration&&(!agreement||!privacy);
  useCreationViewport(confirm);
  // Уход с шага отменяет продолжение, даже если ответ проверки ещё в пути.
  useLayoutEffect(()=>{
    inform('');
    return ()=>{active.current++;};
  },[step]);
  useEffect(()=>{
    if(!until)return;
    const update=()=>{
      const remaining=Math.max(0,Math.ceil((until-Date.now())/1000));
      tick(remaining);
      if(!remaining)setUntil(0);
    };
    update();
    const timer=setInterval(update,500);
    return ()=>clearInterval(timer);
  },[until]);
  async function choose(e){
    const file=e.target.files[0];
    if(!file)return;
    e.target.value='';
    setBusy(true);
    try{setPhoto(await avatarPhoto(file));setPublicPhoto(false);setSyncPhoto(false);inform('');}
    catch{inform('Не удалось загрузить фото. Выберите JPG, PNG или WebP до 12 МБ.');}
    finally{setBusy(false);}
  }
  async function run(fn){
    if(busy||running.current)return;
    running.current=true;
    const version=active.current;
    setBusy(true);inform('');
    try{await fn(()=>active.current===version);}
    catch(error){
      if(version!==active.current)return;
      inform(error.message);
      if(error.retryAfter){tick(error.retryAfter);setUntil(Date.now()+error.retryAfter*1000);}
      if(error.status===401&&!initial){setStep('email');return;}
      if(confirm&&[410,503].includes(error.status))setChallenge(null);
      if(confirm){setCode('');input.current?.focus();}
    }finally{running.current=false;setBusy(false);}
  }
  function send(){
    return run(async current=>{
      if(!email)throw Error('Проверьте адрес почты.');
      if(unsupported)throw Error(providerError);
      const next=await account.start({email});
      if(!current())return;
      setCode('');tick(next.retryAfter);setChallenge({...next,email});setUntil(Date.now()+next.retryAfter*1000);
      setStep('code');input.current?.focus();
    });
  }
  function submit(e){
    e.preventDefault();
    if(missingConsent)return;
    if(login){
      if(!enabled||!email||unsupported)return;
      if(challenge&&seconds&&challenge.email===email){
        setCode('');inform('');setStep('code');
        return;
      }
      return send();
    }
    if(confirm&&(!challenge||code.length!==6))return;
    run(async current=>{
      if(local)return finish(saveProfile({name,emoji,photo}));
      const details={name:name.trim(),emoji};
      if(photo&&syncPhoto&&(!original?.syncedPhoto||photo!==original.photo)){
        Object.assign(details,{syncPhoto:true,profilePhoto:photo,photoRevision:original?.photoRevision??0,photoPrivacy:'__PRIVACY_VERSION__'});
      }else if(original?.syncedPhoto&&(!photo||!syncPhoto)){
        Object.assign(details,{syncPhoto:false,photoRevision:original.photoRevision});
      }
      if(registration){
        details.agreement='__AGREEMENT_VERSION__';
        details.privacy='__PRIVACY_VERSION__';
      }
      const {warning,pending,user}=confirm
        ?await account.change('verify',{id:challenge.id,code,...details},photo,publicPhoto)
        :await account.change('profile',{id:initial?.id,...details},photo,publicPhoto);
      if(current()){
        setCode('');
        if(pending)setStep('account');
        else await finish(null,warning,user);
      }
    });
  }
  const waiting=login&&seconds>0&&!challenge;
  const again=seconds?'Повторить через '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):'Запросить новый код';
  if(confirm)return <form className="code-form" onSubmit={submit}>
    <label className="code-boxes">
      {Array.from({length:6},(_,i)=><span aria-hidden="true" key={i} data-focus={i===Math.min(5,code.length)}>{code[i]}</span>)}
      <input aria-label="Код из письма" aria-describedby={notice?'code-error':undefined} autoFocus ref={input} type="text" autoComplete="one-time-code" inputMode="numeric"
        readOnly={busy||!challenge} value={code} onChange={e=>{setCode(e.target.value.replace(/\D/g,'').slice(0,6));inform('');}}/>
    </label>
    <Button type="button" family="neutral" className="soft-pill" data-waiting={seconds>0||undefined} disabled={busy||seconds>0} onClick={send}>{again}</Button>
    <p id="code-error" role="status">{notice}</p>
    <Button type="submit" family="static" className="primary-pill" disabled={busy||!challenge||code.length!==6} startIcon={<Glyph name="check" size={24}/>}>Продолжить</Button>
  </form>;
  return <form className="profile-form" onSubmit={submit}>
    <AvatarEditor {...{emoji,photo,busy,setEmoji,setPhoto,choose}}/>
    {!local&&original?.syncedPhoto&&(!photo||!syncPhoto)&&<p className="profile-note" role="status">
      После сохранения фото исчезнет с сервера и из профиля на других устройствах.
    </p>}
    {!local&&photo&&<div className="registration-documents">
      <label>
        <input type="checkbox" name="syncPhoto" checked={syncPhoto} disabled={busy} onChange={e=>setSyncPhoto(e.target.checked)}/>
        <span>Сохранить фото в профиле на всех устройствах</span>
      </label>
      <p className="profile-note">Без этой отметки фото профиля останется в этом браузере. <DocumentLink id="privacy">Как хранится фото</DocumentLink></p>
      <label>
        <input type="checkbox" name="publicPhoto" checked={publicPhoto} disabled={busy} onChange={e=>setPublicPhoto(e.target.checked)}/>
        <span>Показывать это фото в новых встречах с этого устройства</span>
      </label>
      <p className="profile-note">Без этой отметки в ленте будет виден эмодзи. Уже опубликованные встречи не изменятся.</p>
    </div>}
    {login&&enabled&&<p className="legal-note" id="email-hint">{providerHint} На почту придёт код входа. Сетевой адрес помогает ограничить частые запросы. <DocumentLink id="privacy">Подробнее</DocumentLink></p>}
    {login&&enabled&&<FloatingField name="email" label="Укажи почту" type="email"
      aria-invalid={unsupported||undefined} aria-describedby={unsupported?'email-error':'email-hint'}
      inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
      required maxLength={254} disabled={busy} value={address} onChange={e=>{
        if(normalizeEmail(e.target.value)!==email)clearConsent();
        setAddress(e.target.value);inform('');setChallenge(null);setUntil(0);tick(0);
      }} onBlur={()=>{if(address&&!email)inform('Проверьте адрес почты.');}}/>}
    {login&&unsupported&&<p id="email-error" className="profile-note" role="status">{providerError}</p>}
    <FloatingField name="nickname" label={initial?'Меня зовут':login?'Имя для нового профиля':'Как тебя зовут?'} autoComplete="nickname"
      maxLength={40} required={!login} disabled={busy} value={name} onChange={e=>{
        if(!e.target.value.trim())clearConsent();
        setName(e.target.value);
      }}/>
    {registration?<div className="registration-documents" role="group" aria-label="Документы для регистрации">
      <label>
        <input type="checkbox" name="agreement" required checked={agreement} disabled={busy} onChange={e=>setAgreement(e.target.checked)}/>
        <span>Принимаю <DocumentLink id="agreement">пользовательское соглашение</DocumentLink></span>
      </label>
      <label>
        <input type="checkbox" name="privacy" required checked={privacy} disabled={busy} onChange={e=>setPrivacy(e.target.checked)}/>
        <span>Подтверждаю ознакомление с <DocumentLink id="privacy">политикой конфиденциальности</DocumentLink></span>
      </label>
    </div>:login&&<div className="registration-links">
      <DocumentLink id="agreement">Пользовательское соглашение</DocumentLink>
      <DocumentLink id="privacy">Политика конфиденциальности</DocumentLink>
    </div>}
    {notice&&<p className="profile-note" role="status">{notice}</p>}
    <Button family="static" className="primary-pill" type="submit" data-waiting={waiting||undefined}
      disabled={busy||missingConsent||(login?(!enabled||!email||unsupported||waiting):!name.trim())}
      endIcon={<Glyph name="arrow-right" size={24}/>}>{busy?'Подождите…':waiting?again:login&&!(seconds&&challenge)?'Получить код':'Продолжить'}</Button>
  </form>;
}

export function ProfileMenu({onLogout,onData,notify}){
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false);
  const root=useRef(),trigger=useRef(),signingOut=useRef(false);
  async function signOut(){
    if(signingOut.current)return;
    signingOut.current=true;
    setBusy(true);
    try{await onLogout();}
    catch(error){notify(error.message);}
    finally{signingOut.current=false;setBusy(false);}
  }
  const info=document.querySelector('link[rel="help"]')?.href;
  useEffect(()=>{
    if(!open)return;
    function outside(event){
      if(!root.current?.contains(event.target))setOpen(false);
    }
    function escape(event){
      if(event.key!=='Escape')return;
      event.stopPropagation();
      setOpen(false);
      trigger.current.focus({preventScroll:true});
    }
    document.addEventListener('pointerdown',outside);
    document.addEventListener('focusin',outside);
    document.addEventListener('keydown',escape,true);
    return ()=>{
      document.removeEventListener('pointerdown',outside);
      document.removeEventListener('focusin',outside);
      document.removeEventListener('keydown',escape,true);
    };
  },[open]);
  return <div className="profile-menu" ref={root}>
    <button type="button" className="profile-options" aria-label="Настройки профиля" ref={trigger}
      aria-expanded={open} aria-controls={open?'profile-settings':undefined} onClick={()=>setOpen(!open)}>
      <Glyph name="menu-dots" size={24}/>
    </button>
    {open&&<nav className="profile-settings" id="profile-settings" aria-label="Профиль и документы">
      {onData&&<button type="button" disabled={busy} onClick={onData}><Glyph name="user-rounded" size={24}/>Мои данные</button>}
      <a href={info||new URL('../requisites.html',import.meta.url).href}><Glyph name="link-round" size={24}/>Показать лицензии</a>
      {onLogout&&<button type="button" disabled={busy} onClick={signOut}>
        <Glyph name="logout" size={24}/>Выйти из профиля
      </button>}
    </nav>}
  </div>;
}

export function Profile({account,profile,update,created,go,newDraft,notify,now,step,setStep,status,finishProfile,publishing,resume,onStop,onRemoved}){
  const user=account.user,person=user||profile;
  const pending=!!account.expires&&!user;
  if(step==='data'&&user)return <PersonalData key={user.id} {...{user,onStop,onRemoved}}/>;
  if(step!=='view'&&step!=='data')return <ProfileForm
    key={step==='edit'?'guest':step==='account'&&user?user.id:'email'}
    initial={step==='edit'?profile:step==='account'?user:null} {...{account,step,setStep}}
    finish={(next,warning,verified)=>{
      if(verified&&(publishing||step==='code'||!user))return finishProfile(verified,warning);
      if(next)update(next);
      setStep('view');
      if(warning)notify(warning);
    }}/>;
  return <section className="profile-body">
    <Avatar person={pending?null:person} large/>
    <h3>{pending?'Почта подтверждена':person?.name||'Гость'}</h3>
    {(account.error||account.checking)&&<p className="profile-note" role="status">{account.error||'Проверяем вход…'}</p>}
    {account.error&&<button className="profile-refresh" onClick={account.refresh}>Повторить проверку</button>}
    {enabled&&!account.checking&&!account.error&&<Button className={user?'soft-pill profile-edit':'soft-pill'} family="neutral"
      startIcon={user?<Glyph name="pen" size={20}/>:undefined} onClick={()=>setStep(user||pending?'account':'email')}>
      {user?'Изменить профиль':pending?'Указать имя':'Войти или создать профиль'}</Button>}
    {!enabled&&<Button className="soft-pill profile-edit" family="neutral" startIcon={<Glyph name="pen" size={20}/>}
      onClick={()=>setStep('edit')}>{profile?'Изменить профиль':'Создать профиль'}</Button>}
    {(!enabled||user)&&<div className="profile-meetings">
      {status&&<p role="status">{status}</p>}
      {created.map(item=><div key={item.id} className="profile-event">
        {ended(item,now)&&<small>Завершена</small>}
        <Meeting item={item} go={go} own/>
      </div>)}
    </div>}
    <div className="profile-create"><CreateButton newDraft={newDraft} resume={resume}/></div>
  </section>;
}
