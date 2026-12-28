import {createElement, useEffect, useLayoutEffect, useRef, useState, Button} from '../vendor/ui.js';
import {guestEmoji, phoneDigits, avatarPhoto, saveProfile} from './identity.js';
import {Glyph, Avatar} from './person.jsx';
import {trial,enabled} from './phone.jsx';
import {AvatarEditor} from './avatar-editor.jsx';
import {FloatingField} from './ui.jsx';
import {CreateButton,useCreationViewport} from './create-button.jsx';
import {Meeting} from './cards.jsx';
import {ended} from '../src/experience.mjs';

function ProfileForm({initial,finish,account,setStep,step,publishing}){
  const [name,setName]=useState(initial?.name||''),[emoji,setEmoji]=useState(()=>initial?.emoji||guestEmoji());
  const [photo,setPhoto]=useState(initial?.photo||''),[busy,setBusy]=useState(false);
  const [publicPhoto,setPublicPhoto]=useState(initial?.publicPhoto===true);
  const [phone,setPhone]=useState(''),[consent,agree]=useState(false);
  const [typing,focusPhone]=useState(false);
  const formatted=phone.replace(/^(\d{3})(\d{3})(\d{2})(\d{2})$/,'$1 $2 $3 $4');
  const [challenge,setChallenge]=useState(null),[code,setCode]=useState('');
  const [until,setUntil]=useState(0),[seconds,tick]=useState(0);
  const [notice,inform]=useState(''),input=useRef();
  const active=useRef(0),running=useRef(false);
  const local=step==='edit',login=step==='phone',confirm=step==='code';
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
    try{setPhoto(await avatarPhoto(file));setPublicPhoto(!local);inform('');}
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
      if(error.retryAfter)setUntil(Date.now()+error.retryAfter*1000);
      if(confirm){setCode('');input.current?.focus();}
    }finally{running.current=false;setBusy(false);}
  }
  function send(){
    return run(async current=>{
      if(!/^9\d{9}$/.test(phone)||!consent)throw Error('Проверьте номер и согласие на отправку.');
      if(trial&&phone!==phoneDigits(document.documentElement.dataset.fixture))throw Error('Введите номер '+document.documentElement.dataset.fixture+'.');
      const next=await account.start({phone:'+7'+phone,consent});
      if(!current())return;
      setCode('');tick(next.retryAfter);setChallenge({...next,phone});setUntil(Date.now()+next.retryAfter*1000);
      setStep('code');input.current?.focus();
    });
  }
  function submit(e){
    e.preventDefault();
    if(login){
      if(!enabled||!consent)return;
      if(challenge&&seconds&&challenge.phone===phone){
        setCode('');inform('');setStep('code');
        return;
      }
      return send();
    }
    run(async current=>{
      if(local)return finish(saveProfile({name,emoji,photo}));
      const details={name:name.trim(),emoji};
      const {warning,pending,user}=confirm
        ?await account.change('verify',{id:challenge.id,code,...details},photo,publicPhoto)
        :await account.change('profile',{id:initial?.id,...details},photo,publicPhoto);
      if(current()){
        if(pending)setStep('account');
        else await finish(null,warning,user);
      }
    });
  }
  const waiting=login&&seconds>0&&challenge?.phone!==phone;
  const again=seconds?'Запросить новый через: 00:'+String(seconds).padStart(2,'0'):'Запросить новый код';
  if(confirm)return <form className="code-form" onSubmit={submit}>
    <label className="code-boxes">
      {Array.from({length:6},(_,i)=><span aria-hidden="true" key={i} data-focus={i===Math.min(5,code.length)}>{code[i]}</span>)}
      <input aria-label="Код из СМС" aria-describedby={notice?'code-error':undefined} autoFocus ref={input} type="text" autoComplete="one-time-code" inputMode="numeric"
        value={code} onChange={e=>{setCode(e.target.value.replace(/\D/g,'').slice(0,6));inform('');}}/>
    </label>
    <Button type="button" family="neutral" className="soft-pill" data-waiting={seconds>0||undefined} disabled={busy||seconds>0} onClick={send}>{again}</Button>
    <p id="code-error" role="status">{notice}</p>
    <Button type="submit" family="static" className="primary-pill" disabled={busy||code.length!==6} startIcon={<Glyph name="check" size={24}/>}>Продолжить</Button>
  </form>;
  return <form className="profile-form" onSubmit={submit}>
    <AvatarEditor {...{emoji,photo,busy,setEmoji,setPhoto,choose}}/>
    <FloatingField name="nickname" label={initial?'Меня зовут':'Как тебя зовут?'} autoComplete="nickname"
      maxLength={40} required={!login} value={name} onChange={e=>setName(e.target.value)}/>
    {login&&enabled&&<div className="phone-field">
      <label>+7<input type="tel" inputMode="tel" autoComplete="tel-national" aria-label="Мобильный телефон" placeholder="_ _ _ _ _ _ _ _ _ _"
        required disabled={busy} value={typing?phone:formatted} onFocus={()=>focusPhone(true)} onBlur={()=>focusPhone(false)} onChange={e=>{
          setPhone(phoneDigits(e.target.value));inform('');setUntil(0);tick(0);
        }}/></label>
    </div>}
    {!login&&!(local&&import.meta.localPreview)&&<div className="phone-field phone-status" aria-label="Телефон">
      {local?'Телефон не привязан':'+7 ••• ••• •• ••'}
    </div>}
    {login&&enabled&&<label className="phone-consent"><input type="checkbox" required checked={consent} disabled={busy}
      onChange={e=>agree(e.target.checked)}/>{trial?'Использовать номер '+document.documentElement.dataset.fixture:'Согласен передать номер в SMS Aero для получения кода входа'}</label>}
    <p className="profile-note" role="status">{notice||(login&&!enabled?'Вход по СМС пока не подключён.':
      !login&&!local&&!initial?(publishing?'Укажите имя, чтобы опубликовать встречу.':'Номер подтверждён. Укажите имя для профиля.'):
      publishing?'После подтверждения профиля встреча появится в общей ленте с вашим именем и аватаром.':
      import.meta.localPreview?'':
      local?'Локальный профиль доступен только в этом браузере. Вход по СМС не выполнен.':
      photo&&!publicPhoto?'Это фото видно только вам. Чтобы показывать его в новых встречах, выберите фото заново.':
      (login?'Для входа достаточно номера. ':'')+'В новых встречах все увидят имя и аватар. На другом устройстве вместо фото будет эмодзи.')}</p>
    {login&&!enabled&&!publishing&&<button type="button" className="profile-phone"
      onClick={()=>setStep('view')}>{import.meta.localPreview?'Профиль и встречи':'Локальный профиль и встречи'}</button>}
    <Button family="static" className="primary-pill" type="submit" data-waiting={waiting||undefined}
      disabled={busy||(login?(!enabled||!consent||!/^9\d{9}$/.test(phone)||waiting):!name.trim())}
      endIcon={<Glyph name="arrow-right" size={24}/>}>{busy?'Подождите…':waiting?again:'Продолжить'}</Button>
  </form>;
}

export function ProfileMenu({onLogout,notify}){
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
      <a href={info||new URL('../credits.html',import.meta.url).href}><Glyph name="link-round" size={24}/>Показать лицензии</a>
      {onLogout&&<button type="button" disabled={busy} onClick={signOut}>
        <Glyph name="logout" size={24}/>Выйти из профиля
      </button>}
    </nav>}
  </div>;
}

export function Profile({account,profile,update,created,go,newDraft,notify,now,step,setStep,status,finishProfile,publishing,resume}){
  const user=account.user,person=user||profile;
  const pending=!!account.expires&&!user;
  if(step!=='view')return <ProfileForm
    key={step==='edit'?'guest':step==='account'&&user?user.id:'phone'}
    initial={step==='edit'?profile:step==='account'?user:null} {...{account,step,setStep,publishing}}
    finish={(next,warning,verified)=>{
      if(verified&&(publishing||step==='code'||!user))return finishProfile(verified,warning);
      if(next)update(next);
      setStep('view');
      if(warning)notify(warning);
      else if(next)notify(import.meta.localPreview?(profile?'Профиль обновлён':'Профиль создан'):
        (profile?'Локальный профиль обновлён':'Локальный профиль создан'));
    }}/>;
  return <section className="profile-body">
    <Avatar person={pending?null:person} large/>
    <h3>{pending?'Телефон подтверждён':person?.name||'Гость'}</h3>
    <p className="profile-note" role="status">{account.error||(account.checking?'Проверяем вход…':
      pending?'Добавьте имя, чтобы создать профиль.':import.meta.localPreview&&enabled?'':
      user?'Встречи привязаны к этому браузеру.':
      enabled?'Вход по номеру телефона':'Вход по СМС пока не подключён.')}</p>
    {account.error&&<button className="profile-phone" onClick={account.refresh}>Повторить проверку</button>}
    {enabled&&!account.checking&&!account.error&&<Button className={user?'soft-pill profile-edit':'soft-pill'} family="neutral"
      startIcon={user?<Glyph name="pen" size={20}/>:undefined} onClick={()=>setStep(user||pending?'account':'phone')}>
      {user?'Изменить профиль':pending?'Указать имя':'Войти или создать профиль'}</Button>}
    {!enabled&&<Button className="soft-pill profile-edit" family="neutral" startIcon={<Glyph name="pen" size={20}/>}
      onClick={()=>setStep('edit')}>{import.meta.localPreview?
        (profile?'Изменить профиль':'Создать профиль без номера'):
        (profile?'Изменить локальный профиль':'Создать локальный профиль')}</Button>}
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
