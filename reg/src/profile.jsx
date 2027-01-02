import {FluentEmoji} from './fluent-emoji.jsx';
import {createElement,Fragment,useEffect,useLayoutEffect,useRef,useState} from '../vendor/ui.js';
import {guestEmoji} from './identity.js';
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
import {MeetingFeedback} from './rendezvous.jsx';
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

function RegistrationChecks({adult,setAdult,agreement,setAgreement,busy}){
  return <>
    <Checkbox name="adult" required checked={adult} disabled={busy} onChange={e=>setAdult(e.target.checked)}>
      Мне исполнилось 18 лет
    </Checkbox>
    <Checkbox name="agreement" required checked={agreement} disabled={busy} onChange={e=>setAgreement(e.target.checked)}>
      Принимаю <DocumentLink id="agreement">пользовательское соглашение</DocumentLink>
    </Checkbox>
    <span className="login-age"><DocumentLink id="privacy">Политика конфиденциальности</DocumentLink></span>
  </>;
}

function AgeScreen({registration=false,restricted=false,error,checks,children}){
  const Panel=registration?'section':'main';
  return <Panel className={registration?'age-screen registration-age':'age-screen'} aria-labelledby="age-title">
    <section>
      <div className="age-intro">
        <FluentEmoji symbol={restricted?'🔒':'📝'}/>
        <h1 id="age-title">{restricted?'Доступ ограничен':registration?'Тебе есть 18 лет?':'Тусовка — с 18 лет'}</h1>
        <p>{restricted?'Профиль ограничен по возрасту. Если это ошибка, напиши нам.':
          registration?'Встречи доступны только совершеннолетним.':'Подтверди возраст и прими обновлённые условия.'}</p>
      </div>
      {!restricted&&<div className="sheet-actions">
        <RegistrationChecks {...checks}/>
      </div>}
      <div className="sheet-actions">
        {error&&<p role="alert">{error}</p>}
        {children}
      </div>
      <footer><div><DocumentLink id="age">Правила 18+</DocumentLink> · <DocumentLink id="complaints">Написать нам</DocumentLink></div>
        <DocumentLink id="removal">Удаление данных</DocumentLink></footer>
    </section>
  </Panel>;
}

export function AdultAccess({account}){
  const [adult,setAdult]=useState(false),[agreement,setAgreement]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const restricted=account.user.ageStatus==='restricted';
  const ready=adult&&agreement&&!restricted;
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
    }catch(e){
      const specific=['consent','account','profile','adultRequired','slowDown','safetyPause'].includes(e.code);
      setError(exit||specific||!navigator.onLine?e.message:'Не удалось сохранить. Повтори позже.');
    }finally{setBusy(false);}
  }
  return <AgeScreen restricted={restricted} error={error}
    checks={{adult,setAdult,agreement,setAgreement,busy}}>
    {!restricted&&<Button fullWidth disabled={busy||!ready} onClick={()=>proceed(false)}>Продолжить</Button>}
    <Button fullWidth family="neutral" disabled={busy} onClick={()=>proceed(true)}>Выйти из профиля</Button>
  </AgeScreen>;
}

const alerts={address:'✉️',emailDomain:'✉️',changed:'👤',session:'🔐',code:'✉️',expired:'✉️',email:'✉️',cookie:'🍪',delivery:'✉️',consent:'📄',name:'👤',slowDown:'⏱️',wait:'⏳',limit:'⏳',paused:'📨'};

// Ошибки на месте заголовка не сдвигают адрес, ячейки кода и действия.
const loginErrors={
  email:['Проверь адрес почты'],
  emailDomain:['Почта не подходит','Только Mail, Яндекс или Рамблер.'],
  delivery:['Письмо не отправлено','Не удалось отправить код. Попробуй ещё раз.'],
  limit:['Лимит писем исчерпан','Запроси код позже.'],
  paused:['Код недоступен','Отправка кодов временно недоступна.'],
  slowDown:['Много запросов'],
  session:['Войди заново','Срок действия сессии истёк.'],
  code:['Код не подошёл'],
  expired:['Код истёк'],
  wait:['Запроси код позже'],
  cookie:['Нужны cookie']
};

function SchoolField({choice,disabled,select}){
  const [open,setOpen]=useState(false);
  const label='Вуз или колледж';
  return <>
    <button type="button" className="float-field school-field" data-empty={!choice||undefined}
      disabled={disabled} aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(true)}>
      <span>{choice?<><small>{label}</small>{choice.name}</>:label}</span>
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

export function ProfileForm({initial,finish,account,setStep,step,dismiss}){
  const original=useRef(initial).current;
  const registration=step==='intro'||step==='age',login=step==='email';
  const confirm=step==='code'||step==='editCode';
  const [name,setName]=useState(initial?.name||''),[emoji,setEmoji]=useState(()=>initial?.emoji||(registration?guestEmoji():''));
  const [avatarColor,setColor]=useState(initial?.avatarColor||'');
  const [removed,setRemoved]=useState(false);
  const [busy,setBusy]=useState(false);
  const [portrait,setPortrait]=useState(original?.portrait||'');
  const [reading,setReading]=useState(false);
  const portraitChanged=portrait!==(removed?'':original?.portrait||'');
  async function removePhoto(){
    setPortrait('');
    if(!original?.portraitStamp||removed)return;
    setReading(true);
    try{
      await api.removeOwnPortrait(original.id,original.portraitStamp);
      setRemoved(true);
      await account.refresh(true);
    }catch(error){setPortrait(portrait);throw error;}
    finally{setReading(false);}
  }
  const locked=busy||reading;
  const [enteredAddress,setAddress]=useState('');
  const address=initial&&account.ownerEmail||enteredAddress;
  const displayAddress=initial&&account.ownerEmail&&supportedEmail(address)?maskEmail(address):address;
  const restoreAddress=!!initial&&!account.ownerEmail&&!!address.trim();
  const email=normalizeEmail(address);
  const [adult,setAdult]=useState(false),[agreement,setAgreement]=useState(false);
  function clearConsent(){setAdult(false);setAgreement(false);contacts.revoke();}
  const [challenge,setChallenge]=useState(null),[code,setCode]=useState('');
  const [until,setUntil]=useState(0),[seconds,tick]=useState(0);
  const [notice,setNotice]=useState(null),input=useRef();
  const active=useRef(0),running=useRef(false),redirectNotice=useRef(),editingContacts=useRef(false);
  const [school,setSchool]=useState(initial?.school||'');
  const choice=schoolById(school);
  const contacts=useContactFields(account,{visible:!!initial,disabled:locked,onChange:()=>setNotice(null)});
  const appearanceEdit=!!initial&&(avatarColor!==(original.avatarColor||''));
  const changingIdentity=profileNeedsCode(original,name,emoji,school,appearanceEdit||portraitChanged)||!!initial&&contacts.changed;
  const incomplete=!login&&!confirm&&(!choice||!name.trim()||!!initial&&!changingIdentity&&!restoreAddress);
  const needsCode=login||changingIdentity;
  const targetStep=original?'editCode':'code';
  const scope=original?{editProfileId:original.id}:{};
  const waiting=needsCode&&seconds>0&&!challenge;
  const missingConsent=registration&&(!adult||!agreement)||!contacts.ready;
  useEffect(()=>{
    if(!challenge?.expiresAt)return;
    const expire=()=>{
      setChallenge(null);setCode('');
      if(step==='code')inform('Запроси новый код','expired');
    };
    const timer=setTimeout(expire,Math.max(0,challenge.expiresAt-Date.now()));
    return ()=>clearTimeout(timer);
  },[challenge,step]);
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
        if(error.status===410||error.reason==='cookie'||error.reason==='delivery')setChallenge(null);
        else input.current?.focus({preventScroll:true});
      }
      if(error.reason==='consent')clearConsent();
      if(error.reason==='contactsChanged'||Object.hasOwn(telegramErrors,error.reason))contacts.reset();
      if((step==='code'&&error.reason==='delivery')||(confirm&&['consent','name','emoji','school','changed','address','emailDomain','contactsChanged',...Object.keys(telegramErrors)].includes(error.reason))||error.status===401){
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
    if(confirm&&(!challenge||code.length!==6||challenge.expiresAt<=Date.now()))return;
    run(async current=>{
      if(step==='code'){
        // Вход не отправляет имя, аватар и согласия. Ветку выбирает сервер
        // только после проверки кода, в том числе при публикации черновика.
        const result=await account.change('verify',{id:challenge.id,code,rememberEmail:challenge.email},challenge.email);
        if(!current())return;
        if(result.pending)setStep('age');
        else await finish(result.warning,result.user,false);
        return;
      }
      if(restoreAddress&&!confirm){
        if(!email)throw Object.assign(Error('Проверь адрес почты'),{reason:'email'});
        await account.rememberEmail(initial.id,email);
        if(!current())return;
        return finish('Почта сохранена');
      }
      const details={name:name.trim(),emoji,avatarColor,statusEmoji:original?.statusEmoji||emoji,school,...contacts.payload};
      const privacy=account.contactsEnabled?'__CONTACTS_PRIVACY__':'__PRIVACY_VERSION__';
      if(portraitChanged)Object.assign(details,{portrait,portraitStamp:removed?'':original?.portraitStamp||'',portraitPolicy:privacy});
      if(registration){
        if(!account.pendingId)throw Object.assign(Error('Войди заново'),{status:401});
        details.pendingId=account.pendingId;
        details.adult=adult;
        details.agreement=account.contactsEnabled?'__CONTACTS_AGREEMENT__':'__AGREEMENT_VERSION__';
        details.privacy=privacy;
      }
      const {warning,user,created}=confirm
        ?await account.change('verify',{id:challenge.id,code,...scope,...details},email)
        :await account.change('profile',details);
      if(current()){
        setCode('');
        await finish(warning,user,created);
      }
    });
  }
  if(login||step==='code'){
    const feedback=loginErrors[notice?.reason];
    const title=feedback?.[0]||(login?'Вход по почте':'Код из письма');
    const explanation=feedback?feedback[1]:notice?.message;
    return <BottomSheet label={title} busy={busy} close={dismiss} centered={!compact.matches}>
      {hide=><form className="action-sheet auth-sheet" noValidate onSubmit={submit}>
        <div className="illustration" aria-hidden="true"><FluentEmoji symbol={login?'📭':'📨'}/></div>
        <div className="sheet-copy">
          <h2 aria-live="polite">{title}</h2>
          {explanation&&<p role="alert">{explanation}</p>}
          {login?<FloatingField name="email" label="Напиши свою почту" type="email" showLabel={false}
            className="email-field" autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false}
            aria-invalid={['email','emailDomain','address'].includes(notice?.reason)||undefined}
            required maxLength={254} readOnly={busy} value={address} onChange={e=>{
              setAddress(e.target.value);setNotice(null);
              if(normalizeEmail(e.target.value)!==challenge?.email)setChallenge(null);
            }}/>:<strong>{address.trim()}</strong>}
          {login&&<span className="login-age"><DocumentLink id="age">18+</DocumentLink> · <DocumentLink id="privacy">Политика конфиденциальности</DocumentLink></span>}
          {!login&&<><CodeInput label="Код из письма" value={code} input={input} locked={busy||!challenge}
            error={notice?.reason==='code'} onChange={value=>{setCode(value);setNotice(null);}}/>
            {notice?.reason==='cookie'?<p role="alert" className="cookie-hint">Разреши cookie для входа</p>:
              <ResendButton compact {...{busy,seconds,send}}/>}</>}
        </div>
        <div className="sheet-actions">
          <Button fullWidth type="submit" loading={busy}
            disabled={!enabled||busy||(login?waiting||!address.trim():!challenge||code.length!==6)}>
            {login?(waiting?'Повторить через '+remainingTime(seconds):'Получить код'):'Продолжить'}
          </Button>
          {login?<Button fullWidth className="auth-cancel" type="button" family="neutral" disabled={busy} onClick={hide}>Отмена</Button>:
            <Button fullWidth type="button" family="neutral" disabled={busy} onClick={()=>setStep('email')}>Изменить почту</Button>}
        </div>
      </form>}
    </BottomSheet>;
  }
  if(step==='age')return <AgeScreen registration error={notice?.message}
    checks={{adult,setAdult,agreement,setAgreement,busy}}>
    <Button fullWidth disabled={missingConsent} onClick={()=>setStep('intro')}>Продолжить</Button>
    <Button fullWidth family="neutral" onClick={dismiss}>Назад</Button>
  </AgeScreen>;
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
  const label=waiting?'Повторить через '+remainingTime(seconds):initial?(restoreAddress&&!changingIdentity?'Сохранить':'Продолжить'):'Создать профиль';
  return <form className="profile-form" noValidate onSubmit={submit}>
    <div className="profile-fields form-scroll" data-expanded={registration}>
      <AvatarEditor busy={locked} {...{portrait,setPortrait,setReading,emoji,setEmoji,avatarColor,setColor,removePhoto}}/>
      <FloatingField name="nickname" label="Ваш псевдоним" example="Например, Алина К."
        autoComplete="nickname" maxLength={40} required disabled={locked} value={name}
        aria-invalid={notice?.reason==='name'||undefined} onChange={e=>{
          setName(e.target.value);setNotice(null);
        }}/>
      <SchoolField choice={choice} disabled={locked} select={id=>{setSchool(id);setNotice(null);}}/>
      {initial&&<FloatingField name="email" label="Почта профиля"
        className="email-field" type="email" showLabel={false} readOnly={!!initial&&!!account.ownerEmail}
        aria-invalid={['email','emailDomain','address'].includes(notice?.reason)||undefined}
        inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
        required={needsCode} maxLength={254} disabled={locked} value={displayAddress} onChange={e=>{
          setAddress(e.target.value);setNotice(null);setChallenge(null);setUntil(0);tick(0);
        }}/>}
      {contacts.fields}
    </div>
    <ActionBar className="form-actions">
        {warning}
        {missingConsent?<Button family="static" className="primary-pill" type="button" disabled={locked}
          onClick={()=>setStep('age')} endIcon={<Glyph name="arrow-right" size={24}/>}>Проверить условия</Button>:
        <Button family="static" className="primary-pill" type="submit" loading={busy}
          disabled={!enabled||locked||invalid||missingConsent||waiting||(needsCode&&!address.trim())||incomplete}
          endIcon={<Glyph name="arrow-right" size={24}/>}>{label}</Button>}
    </ActionBar>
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

function ProfileEvents({status,items,now,go,profileId}){
  const [pending,setPending]=useState([]);
  const [selected,select]=useState(null);
  const {mine,going}=profileMeetings(items.filter(item=>visibleInFeed(item,now)));
  // Запрашиваем только в открытом профиле, без таймера и отметок прочтения.
  const activeIds=[...mine,...going].map(item=>item.id).sort().join(',');
  useEffect(()=>{
    let request;
    function refresh(){
      request?.abort();
      if(document.hidden)return;
      const task=request=new AbortController();
      api.pendingFeedback(profileId,task.signal).then(rows=>{
        if(!task.signal.aborted)setPending(rows);
      }).catch(()=>{if(!task.signal.aborted)setPending([]);});
    }
    refresh();
    document.addEventListener('visibilitychange',refresh);
    return ()=>{request?.abort();document.removeEventListener('visibilitychange',refresh);};
  },[profileId,activeIds]);
  const available=pending.filter(row=>row.until*1000>now);
  const current=available.find(row=>row.id===selected);
  function done(){
    setPending(rows=>rows.filter(row=>row.id!==selected));
    select(null);
  }
  if(status)return <InlineAlert>{status}</InlineAlert>;
  if(!mine.length&&!going.length&&!available.length)return <EmptyState compact emoji="🗓️" title="У тебя пока нет встреч"/>;
  return <>
    <ProfileMeetingList title="Мои встречи" items={mine} go={go}/>
    <ProfileMeetingList title="Я иду" items={going} go={go}/>
    {!!available.length&&<section className="profile-meetings">
      <h3>Как прошла встреча?</h3>
      {available.map(row=><Button key={row.id} fullWidth family="neutral" className="survey-entry"
        aria-haspopup="dialog" onClick={()=>select(row.id)} endIcon={<Glyph name="arrow-right" size={24}/>}>
        <span>{row.title}</span>
      </Button>)}
    </section>}
    {current&&<MeetingFeedback {...current} profileId={profileId} close={()=>select(null)} done={done}/>}
  </>;
}

export function Profile({account,profile,mobile,items,now,go,newDraft,notify,step,setStep,status,finishProfile,onSchool,publishing,resume,dismiss}){
  const user=account.user,person=user||profile,school=schoolById(user?.school);
  const editing=step==='account'||step==='editCode';
  if(step!=='view')return <ProfileForm key={editing&&user?user.id:account.pendingId}
    initial={editing?user:null} {...{account,step,setStep,dismiss}}
    finish={(warning,verified,created)=>{
      if(verified&&(publishing||!user))return finishProfile(verified,warning,created);
      const selected=schoolById(verified?.school);
      if(selected&&selected.id!==user?.school)onSchool(selected);
      setStep('view');notify(warning||'Профиль обновлён');
    }}/>;
  const identity=[school?.name,maskEmail(account.ownerEmail)].filter(Boolean).join(' · ');
  return <section className="profile-body">
    <div className="profile-content form-scroll">
      <div className="profile-summary">
        <Avatar person={person} large/>
        <h3>{person?<Author person={person} size={24}/>:'Гость'}</h3>
        {user&&<div className="profile-identity">
          {identity&&<span>{identity}</span>}
          {!account.ownerEmail&&<button type="button" onClick={()=>setStep('account')}>Указать почту профиля</button>}
          {user.telegramVerified===true&&account.contacts?.telegram&&<span>@{account.contacts.telegram}</span>}
        </div>}
        {enabled&&!account.checking&&!account.error&&<Button className="profile-edit" family="neutral" size="xs"
          startIcon={user?<Glyph name="pen" size={20}/>:undefined} onClick={()=>setStep(user?'account':'email')}>
          {user?'Изменить профиль':'Войти или создать профиль'}</Button>}
      </div>
      {user&&<ProfileEvents key={user.id} profileId={user.id} {...{status,items,now,go}}/>}
    </div>
    {(mobile||account.error)&&<ActionBar className="profile-create">
      {account.error&&<Notification message="Нет связи с сервисом входа" emoji="🔒" duration={0}/>}
      {account.error&&<Button fullWidth className="profile-retry" family="neutral" onClick={account.refresh}>Повторить проверку</Button>}
      {mobile&&<CreateButton key={user?.id} newDraft={newDraft} resume={resume} resumeLabel="Продолжить черновик" label={user?'Создать встречу':undefined}/>}
    </ActionBar>}
  </section>;
}
