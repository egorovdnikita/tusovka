import {FluentEmoji} from './fluent-emoji.jsx';
import {createElement,Fragment,useEffect,useLayoutEffect,useRef,useState} from '../vendor/ui.js';
import {guestEmoji,avatarPhoto,profilePhotoUpdate} from './identity.js';
import {Glyph,Avatar,Author} from './person.jsx';
import {Checkbox,CodeInput,ResendButton} from './verification.jsx';
import {useContactFields} from './phone.jsx';
import {telegramErrors} from './contact-fields.mjs';
import {normalizeEmail,maskEmail,supportedEmail,logoutNotice,remainingTime,profileNeedsCode} from './email-address.js';
import {api} from './api.mjs';
import {enabled} from './email.jsx';
import {AvatarEditor} from './avatar-editor.jsx';
import {compact,FloatingField} from './ui.jsx';
import {CreateButton} from './create-button.jsx';
import {ProfileMeetingList} from './cards.jsx';
import {profileMeetings} from './profile-meetings.mjs';
import {visibleInFeed} from './promotion.mjs';
import {CommunityList} from './feed.jsx';
import {schoolById} from './communities.mjs';
import {BottomSheet} from './sheets.jsx';
import {Button,ContextMenu,InlineAlert,EmptyState,ActionBar,Notification} from './product.jsx';

function DocumentLink({id,children}){
  return <a href={'/requisites.html#'+id} target="_blank" rel="noopener noreferrer">{children}</a>;
}

function RegistrationChecks({adult,setAdult,agreement,setAgreement,privacy,setPrivacy,busy}){
  return <>
    <Checkbox name="adult" required checked={adult} disabled={busy} onChange={e=>setAdult(e.target.checked)}>
      Мне исполнилось 18 лет
    </Checkbox>
    <Checkbox name="agreement" required checked={agreement} disabled={busy} onChange={e=>setAgreement(e.target.checked)}>
      Принимаю <DocumentLink id="agreement">пользовательское соглашение</DocumentLink>
    </Checkbox>
    <Checkbox name="privacy" required checked={privacy} disabled={busy} onChange={e=>setPrivacy(e.target.checked)}>
      Ознакомлен с <DocumentLink id="privacy">политикой конфиденциальности</DocumentLink>
    </Checkbox>
  </>;
}

export function AdultAccess({account}){
  const [adult,setAdult]=useState(false),[agreement,setAgreement]=useState(false),[privacy,setPrivacy]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const restricted=account.user.ageStatus==='restricted';
  const ready=adult&&agreement&&privacy&&!restricted;
  async function proceed(exit){
    if(busy||(!exit&&!ready))return;
    setBusy(true);setError('');
    try{
      if(exit)await account.change('logout');
      else{
        await api.confirmAge(account.user.id,{adult,
          agreement:account.contactsEnabled?'__CONTACTS_AGREEMENT__':'__AGREEMENT_VERSION__',
          privacy:account.contactsEnabled?'__CONTACTS_PRIVACY__':'__PRIVACY_VERSION__'});
        await account.refreshContacts();
      }
    }catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  return <main className="age-screen"><section aria-labelledby="age-title">
    <h1 id="age-title">{restricted?'Доступ ограничен':'Тусовка — с 18 лет'}</h1>
    <p>{restricted?'Профиль ограничен по возрасту. Если это ошибка, напиши нам.':
      'Мы обновили условия. Чтобы продолжить, подтверди возраст и ознакомься с документами.'}</p>
    {!restricted&&<RegistrationChecks {...{adult,setAdult,agreement,setAgreement,privacy,setPrivacy,busy}}/>}
    {error&&<p role="alert">{error}</p>}
    {!restricted&&<Button fullWidth disabled={busy||!ready} onClick={()=>proceed(false)}>Продолжить</Button>}
    <Button fullWidth family="neutral" disabled={busy} onClick={()=>proceed(true)}>Выйти из профиля</Button>
    <footer><DocumentLink id="age">Правила 18+</DocumentLink><DocumentLink id="complaints">Написать нам</DocumentLink>
      <DocumentLink id="removal">Удаление данных</DocumentLink></footer>
  </section></main>;
}

const alerts={address:'✉️',emailDomain:'✉️',changed:'👤',session:'🔐',code:'✉️',expired:'✉️',email:'✉️',cookie:'🍪',delivery:'✉️',image:'📷',consent:'📄',name:'👤',slowDown:'⏱️',wait:'⏳',limit:'⏳',paused:'📨'};

function SchoolField({choice,disabled,select}){
  const [open,setOpen]=useState(false);
  const label='Вуз или колледж';
  return <>
    <button type="button" className="float-field school-field" data-empty={!choice||undefined}
      disabled={disabled} aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(true)}>
      <span>{choice?<><small>Лента новых встреч</small>{choice.name}</>:label}</span>
      <Glyph name="alt-arrow-right" size={20}/>
    </button>
    {open&&<BottomSheet label={label} close={()=>setOpen(false)} centered={!compact.matches}>
      {(_,exit)=><section className="school-picker">
        <h2>{label}</h2>
        <div className="school-scroll">
          <CommunityList current={choice} profile select={place=>exit(()=>{select(place.id);setOpen(false);})}/>
        </div>
      </section>}
    </BottomSheet>}
  </>;
}

function ProfileForm({initial,finish,account,setStep,step,publishing}){
  const original=useRef(initial).current;
  const registration=step==='intro',login=step==='email';
  const confirm=step==='code'||step==='editCode';
  const [name,setName]=useState(initial?.name||''),[emoji,setEmoji]=useState(()=>initial?.emoji||(registration?guestEmoji():''));
  // До отдельного разрешения снимок живёт только в предпросмотре.
  const [preview,previewPhoto]=useState('');
  const [{photo,photoSelected},setAvatar]=useState(()=>({photo:initial?.photo||'',photoSelected:false}));
  const [busy,setBusy]=useState(false);
  const [storageNotice,showStorageNotice]=useState('');
  const locked=busy||!!storageNotice||!!preview;
  const [enteredAddress,setAddress]=useState('');
  const address=initial&&account.ownerEmail||enteredAddress;
  const displayAddress=initial&&account.ownerEmail&&supportedEmail(address)?maskEmail(address):address;
  const restoreAddress=!!initial&&!account.ownerEmail&&!!address.trim();
  const email=normalizeEmail(address);
  const [adult,setAdult]=useState(false),[agreement,setAgreement]=useState(false),[privacy,setPrivacy]=useState(false);
  function clearConsent(){setAdult(false);setAgreement(false);setPrivacy(false);contacts.revoke();}
  const [challenge,setChallenge]=useState(null),[code,setCode]=useState('');
  const [until,setUntil]=useState(0),[seconds,tick]=useState(0);
  const [notice,setNotice]=useState(null),input=useRef();
  const active=useRef(0),running=useRef(false),redirectNotice=useRef(),editingContacts=useRef(false);
  const [school,setSchool]=useState(initial?.school||'');
  const choice=schoolById(school);
  const contacts=useContactFields(account,{visible:!!initial,disabled:locked,onChange:()=>setNotice(null)});
  const photoEdit=!!initial&&(photoSelected||photo!==(original?.photo||''));
  const changingIdentity=profileNeedsCode(original,name,emoji,school,photoEdit)||!!initial&&contacts.changed;
  const incomplete=!login&&!confirm&&(!choice||!name.trim()||!!initial&&!changingIdentity&&!restoreAddress);
  const needsCode=login||changingIdentity;
  const targetStep=original?'editCode':'code';
  const scope=original?{editProfileId:original.id}:{};
  const waiting=needsCode&&seconds>0&&!challenge;
  const missingConsent=registration&&(!adult||!agreement||!privacy)||!contacts.ready;
  function inform(message,reason){setNotice(message?{message,reason}:null);}
  const warning=notice&&<Notification message={notice.message} emoji={alerts[notice.reason]||'⚠️'} onDismiss={()=>setNotice(null)}/>;
  useLayoutEffect(()=>{
    setNotice(redirectNotice.current||null);redirectNotice.current=null;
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
  useLayoutEffect(()=>{
    // При смене привязки или истечении проверки не сохраняем профиль с пропущенным Telegram.
    if(step==='editCode'&&!busy&&editingContacts.current&&(!contacts.changed||contacts.expired)){
      redirectNotice.current=contacts.expired?{message:telegramErrors.telegramExpired,reason:'telegramExpired'}:
        {message:'Контакты изменились. Проверь их ещё раз',reason:'contactsChanged'};
      setStep('account');
    }
  },[step,busy,contacts.changed,contacts.expired]);
  async function choose(e){
    const file=e.currentTarget.files[0];
    if(!file||locked||running.current)return;
    e.currentTarget.value='';
    const version=active.current;
    setBusy(true);
    try{
      const preview=await avatarPhoto(file);
      if(version===active.current){previewPhoto(preview);setNotice(null);}
    }catch{
      if(version===active.current)inform('Фото не загрузилось','image');
    }finally{setBusy(false);}
  }
  function removePhoto(){
    setAvatar({photo:'',photoSelected:false});
  }
  async function run(fn){
    if(busy||running.current)return;
    running.current=true;
    const version=active.current;
    setBusy(true);setNotice(null);
    try{await fn(()=>active.current===version);}
    catch(error){
      if(version!==active.current)return;
      if(error.retryAfter){tick(error.retryAfter);setUntil(Date.now()+error.retryAfter*1000);}
      if(confirm){
        setCode('');
        if(error.status===410||error.reason==='cookie')setChallenge(null);
        else input.current?.focus({preventScroll:true});
      }
      if(error.reason==='consent')clearConsent();
      if(error.reason==='contactsChanged'||Object.hasOwn(telegramErrors,error.reason))contacts.reset();
      if((confirm&&['consent','name','emoji','school','image','changed','address','emailDomain','contactsChanged',...Object.keys(telegramErrors)].includes(error.reason))||error.status===401){
        redirectNotice.current={message:error.message,reason:error.status===401?'session':error.reason};
        setStep(original&&error.status!==401?'account':'email');
      }
      inform(error.message,error.status===401?'session':error.reason);
    }finally{running.current=false;setBusy(false);}
  }
  function send(){
    return run(async current=>{
      if(!email)throw Object.assign(Error('Проверь адрес почты'),{reason:'email'});
      const next=await account.start({email,...scope});
      if(!current())return;
      setCode('');tick(next.retryAfter);setChallenge({...next,email});setUntil(Date.now()+next.retryAfter*1000);
      setStep(targetStep);input.current?.focus({preventScroll:true});
    });
  }
  function submit(e){
    e.preventDefault();
    if(locked||incomplete||missingConsent||!enabled||(!confirm&&waiting))return;
    if(!confirm&&needsCode){
      editingContacts.current=contacts.changed;
      if(challenge&&seconds&&challenge.email===email){
        setCode('');setNotice(null);setStep(targetStep);
        return;
      }
      return send();
    }
    if(confirm&&(!challenge||code.length!==6))return;
    run(async current=>{
      if(step==='code'){
        // Вход не отправляет имя, аватар и согласия. Ветку выбирает сервер
        // только после проверки кода, в том числе при публикации черновика.
        const result=await account.change('verify',{id:challenge.id,code,rememberEmail:challenge.email},undefined,challenge.email);
        if(!current())return;
        if(result.pending)setStep('intro');
        else await finish(result.warning,result.user,false);
        return;
      }
      if(restoreAddress&&!confirm){
        if(!email)throw Object.assign(Error('Проверь адрес почты'),{reason:'email'});
        await account.rememberEmail(initial.id,email);
        if(!current())return;
        return finish('Почта сохранена');
      }
      const details={name:name.trim(),emoji,school,...contacts.payload};
      const privacy=account.contactsEnabled?'__CONTACTS_PRIVACY__':'__PRIVACY_VERSION__';
      if(details.name)Object.assign(details,profilePhotoUpdate(original,photo,privacy,photoSelected));
      if(registration){
        if(!account.pendingId)throw Object.assign(Error('Войди заново'),{status:401});
        details.pendingId=account.pendingId;
        details.adult=adult;
        details.agreement=account.contactsEnabled?'__CONTACTS_AGREEMENT__':'__AGREEMENT_VERSION__';
        details.privacy=privacy;
      }
      const {warning,user,created,reviewPhoto}=confirm
        ?await account.change('verify',{id:challenge.id,code,...scope,...details},photo,email)
        :await account.change('profile',details,photo);
      if(current()){
        setCode('');
        if(reviewPhoto&&!publishing)showStorageNotice(warning);
        else await finish(warning,user,created);
      }
    });
  }
  if(confirm)return <form className="code-form" noValidate onSubmit={submit}>
    <div className="verification-form form-scroll">
      <div className="code-recipient"><span>Отправили код на</span><strong>{address.trim()}</strong></div>
      <CodeInput value={code} input={input} locked={busy||!challenge} error={notice?.reason==='code'}
        onChange={value=>{setCode(value);setNotice(null);}}/>
      <ResendButton {...{busy,seconds,send}}/>
    </div>
    <ActionBar className="form-actions">
      {warning}
      <Button type="submit" family="static" className="primary-pill" loading={busy}
        disabled={busy||!challenge||code.length!==6} startIcon={<Glyph name="check" size={24}/>}>Продолжить</Button>
    </ActionBar>
  </form>;

  const invalid=['email','emailDomain','address','limit','paused','name','school','consent'].includes(notice?.reason);
  const label=waiting?'Повторить через '+remainingTime(seconds):login?
    (challenge&&seconds?'Продолжить':'Получить код'):
    initial?(restoreAddress&&!changingIdentity?'Сохранить':'Продолжить'):'Создать профиль';
  return <form className="profile-form" noValidate onSubmit={submit}>
    <div className="profile-fields form-scroll" data-login={login||undefined} data-expanded={registration} data-saved={!!storageNotice}>
      {login?<div className="login-illustration"><FluentEmoji symbol="📬"/></div>:<>
        <AvatarEditor busy={locked} {...{emoji,photo,photoSelected,setEmoji,removePhoto,choose}}/>
        <FloatingField name="nickname" label={initial?'Меня зовут':'Как тебя зовут?'}
          autoComplete="nickname" showLabel={!!initial} maxLength={40} required disabled={locked} value={name}
          aria-invalid={notice?.reason==='name'||undefined} onChange={e=>{
            setName(e.target.value);setNotice(null);
          }}/>
        <SchoolField choice={choice} disabled={locked} select={id=>{setSchool(id);setNotice(null);}}/>
      </>}
      {(login||initial)&&<FloatingField name="email" label={initial?'Почта профиля':'Напиши свою почту'}
        className="email-field" type="email" showLabel={false} readOnly={!!initial&&!!account.ownerEmail}
        aria-invalid={['email','emailDomain','address'].includes(notice?.reason)||undefined}
        inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
        required={needsCode} maxLength={254} disabled={locked} value={displayAddress} onChange={e=>{
          setAddress(e.target.value);setNotice(null);setChallenge(null);setUntil(0);tick(0);
        }}/>}
      {login&&<span className="login-age"><DocumentLink id="age">18+</DocumentLink> · <DocumentLink id="privacy">Политика конфиденциальности</DocumentLink></span>}
      {contacts.fields}
      {registration&&<RegistrationChecks {...{adult,setAdult,agreement,setAgreement,privacy,setPrivacy,busy}}/>}
    </div>
    <ActionBar className="form-actions">
      {storageNotice?<Fragment>
        <Notification message={storageNotice} emoji="📷" duration={0}/>
        <Button key="acknowledge" autoFocus type="button" className="primary-pill" onClick={()=>setStep('view')}
          endIcon={<Glyph name="check" size={24}/>}>Готово</Button>
      </Fragment>:<Fragment>
        {warning}
        <Button family="static" className="primary-pill" type="submit" loading={busy}
          disabled={!enabled||locked||invalid||missingConsent||waiting||(needsCode&&!address.trim())||incomplete}
          endIcon={<Glyph name="arrow-right" size={24}/>}>{label}</Button>
      </Fragment>}
    </ActionBar>
    {preview&&<BottomSheet label="Показывать фото участникам?" close={()=>previewPhoto('')} centered={!compact.matches}>
      {(_,exit)=><section className="action-sheet photo-permission">
        <img src={preview} alt="Выбранное фото профиля"/>
        <div className="sheet-copy">
          <h2>Показывать фото участникам?</h2>
          <p>Фото увидят организатор и участники твоих встреч. Записаться может любой пользователь без одобрения.</p>
          <p>Выбирай своё фото без других людей. Снимок можно убрать в профиле. <DocumentLink id="avatar">Условия показа</DocumentLink></p>
        </div>
        <div className="sheet-actions">
          <Button type="button" fullWidth onClick={()=>exit(()=>{
            setAvatar({photo:preview,photoSelected:true});
            previewPhoto('');
          })}>Разрешить показ</Button>
          <Button type="button" family="neutral" fullWidth onClick={()=>exit(()=>{
            removePhoto();
            previewPhoto('');
          })}>Оставить эмодзи</Button>
        </div>
      </section>}
    </BottomSheet>}
  </form>;
}

function LogoutSheet({close,onLogout,ownerEmail}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const active=useRef(false);
  async function logout(){
    if(active.current)return;
    active.current=true;setBusy(true);
    try{await onLogout();close();}
    catch{active.current=false;setBusy(false);setError('Не удалось выйти из профиля');}
  }
  return <BottomSheet label="Выйти из профиля?" busy={busy} close={close} centered={!compact.matches}>
    {hide=><div className="action-sheet">
      <div className="illustration" aria-hidden="true"><FluentEmoji symbol="👋"/></div>
      <div className="sheet-copy">
        <h2>Выйти из профиля?</h2>
        <p>{logoutNotice(ownerEmail)}</p>
        {error&&<InlineAlert>{error}</InlineAlert>}
      </div>
      <div className="sheet-actions">
        <Button fullWidth family="danger" disabled={busy} loading={busy} onClick={logout}>Выйти</Button>
        <Button fullWidth family="neutral" disabled={busy} onClick={hide}>Отмена</Button>
      </div>
    </div>}
  </BottomSheet>;
}

export function ProfileMenu({onLogout,ownerEmail}){
  const [confirm,setConfirm]=useState(false);
  return <>
    <ContextMenu label="Настройки профиля" triggerClass="profile-options" items={[
      {label:'Правила и документы',icon:'document-text',href:'/requisites.html'},
      ...(onLogout?[{label:'Выйти из профиля',icon:'logout',danger:true,onClick:()=>setConfirm(true)}]:[])
    ]}/>
    {confirm&&<LogoutSheet close={()=>setConfirm(false)} onLogout={onLogout} ownerEmail={ownerEmail}/>}
  </>;
}

function ProfileEvents({status,items,now,go}){
  if(status)return <InlineAlert>{status}</InlineAlert>;
  const {mine,going}=profileMeetings(items.filter(item=>visibleInFeed(item,now)));
  if(!mine.length&&!going.length)return <EmptyState compact emoji="🗓️" title="У тебя пока нет встреч"/>;
  return <>
    <ProfileMeetingList title="Мои встречи" items={mine} go={go}/>
    <ProfileMeetingList title="Я иду" items={going} go={go}/>
  </>;
}

export function Profile({account,profile,items,now,go,newDraft,notify,step,setStep,status,finishProfile,onSchool,publishing,resume}){
  const user=account.user,person=user||profile,school=schoolById(user?.school);
  const editing=step==='account'||step==='editCode';
  if(step!=='view')return <ProfileForm key={editing&&user?user.id:step==='intro'?account.pendingId:'email'}
    initial={editing?user:null} {...{account,step,setStep,publishing}}
    finish={(warning,verified,created)=>{
      if(verified&&(publishing||step==='code'||!user))return finishProfile(verified,warning,created);
      const selected=schoolById(verified?.school);
      if(selected&&selected.id!==user?.school)onSchool(selected);
      setStep('view');notify(warning||'Профиль обновлён');
    }}/>;
  const identity=[school?.name,maskEmail(account.ownerEmail)].filter(Boolean).join(' · ');
  return <section className="profile-body">
    <div className="profile-content form-scroll">
      <div className="profile-summary">
        <Avatar person={person} large/>
        <h3>{person?<Author person={person}/>:'Гость'}</h3>
        {user&&<div className="profile-identity">
          {identity&&<span>{identity}</span>}
          {!account.ownerEmail&&<button type="button" onClick={()=>setStep('account')}>Указать почту профиля</button>}
          {user.telegramVerified===true&&account.contacts?.telegram&&<span>@{account.contacts.telegram}</span>}
        </div>}
        {enabled&&!account.checking&&!account.error&&<Button className="profile-edit" family="neutral" size="xs"
          startIcon={user?<Glyph name="pen" size={20}/>:undefined} onClick={()=>setStep(user?'account':'email')}>
          {user?'Изменить профиль':'Войти или создать профиль'}</Button>}
      </div>
      {user&&<ProfileEvents {...{status,items,now,go}}/>}
    </div>
    <ActionBar className="profile-create">
      {account.error&&<Notification message="Нет связи с сервисом входа" emoji="🔒" duration={0}/>}
      {account.checking&&<Notification message="Проверяем вход…" emoji="⏳" duration={0}/>}
      {account.error&&<Button fullWidth className="profile-retry" family="neutral" onClick={account.refresh}>Повторить проверку</Button>}
      <CreateButton key={user?.id} newDraft={newDraft} resume={resume} label={user?'Создать встречу':undefined}/>
    </ActionBar>
  </section>;
}
