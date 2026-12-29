import {FluentEmoji} from './fluent-emoji.jsx';
import {createElement,Fragment,useEffect,useLayoutEffect,useRef,useState} from '../vendor/ui.js';
import {guestEmoji,avatarPhoto,profilePhotoUpdate} from './identity.js';
import {Glyph,Avatar,Author} from './person.jsx';
import {normalizeEmail,codeDigits,remainingTime,profileNeedsCode} from './email-address.js';
import {enabled} from './email.jsx';
import {AvatarEditor} from './avatar-editor.jsx';
import {compact,FloatingField} from './ui.jsx';
import {CreateButton} from './create-button.jsx';
import {Meeting} from './cards.jsx';
import {BottomSheet} from './sheets.jsx';
import {Button,ContextMenu,InlineAlert,EmptyState,ActionBar,Notification} from './product.jsx';

function DocumentLink({id,children}){
  return <a href={'/requisites.html#'+id} target="_blank" rel="noopener noreferrer">{children}</a>;
}

function Checkbox({children,...props}){
  return <div className="round-check">
    <input {...props} type="checkbox" id={'consent-'+props.name}/>
    <span aria-hidden="true"><Glyph name="check" size={16}/></span>
    <label htmlFor={'consent-'+props.name}>{children}</label>
  </div>;
}

function AvatarConsent({candidate,approve,cancel}){
  return <BottomSheet label="Публичный аватар" close={cancel} centered={!compact.matches}>
    {(hide,exit)=><div className="action-sheet avatar-consent">
      <img className="avatar-consent-preview" src={candidate} width={128} height={128} alt="Выбранное фото"/>
      <h2>Публичный аватар</h2>
      <p>Фото будет видно всем в новых встречах, созданных с любого устройства. Оно может появиться в списке участников и в открытом профиле.</p>
      <a className="avatar-consent-link" href="/requisites.html#avatar" target="_blank" rel="noopener noreferrer">Согласие на публикацию фото</a>
      <Button fullWidth type="button" onClick={()=>exit(approve)}>Сделать аватар публичным</Button>
      <Button fullWidth type="button" family="neutral" onClick={hide}>Отмена</Button>
    </div>}
  </BottomSheet>;
}

function CodeDigit({value,active}){
  return <span className="code-digit" data-focus={active} aria-hidden="true">{value}</span>;
}

// Один нативный input сохраняет автозаполнение, выделение и системную клавиатуру.
function CodeInput({value,onChange,input,locked,error}){
  useLayoutEffect(()=>{input.current?.focus({preventScroll:true});},[input]);
  const [cursor,setCursor]=useState(0);
  const [focused,setFocused]=useState(false);
  function position(e){setCursor(e.currentTarget.selectionStart??value.length);}
  function update(text){
    const digits=codeDigits(text);
    onChange(digits);
    setCursor(digits.length);
  }
  return <div className="code-boxes">
    {Array.from({length:6},(_,index)=><CodeDigit key={index} value={value[index]}
      active={!locked&&focused&&index===Math.min(5,value.length,cursor)}/>)}
    <input aria-label="Код из почты" aria-invalid={!!error} ref={input}
      type="text" autoComplete="one-time-code" inputMode="numeric" spellCheck={false}
      readOnly={locked} value={value} onChange={e=>update(e.target.value)}
      onPaste={e=>{e.preventDefault();if(!locked)update(e.clipboardData.getData('text'));}}
      onFocus={e=>{setFocused(true);position(e);}} onBlur={()=>setFocused(false)} onSelect={position}
      onClick={event=>{
        const field=event.currentTarget;
        if(!event.detail||field.selectionStart!==field.selectionEnd)return;
        const {left,width}=field.getBoundingClientRect();
        const i=Math.max(0,Math.min(value.length,Math.floor(6*(event.clientX-left)/width)));
        field.setSelectionRange(i,Math.min(value.length,i+1));setCursor(i);
      }}/>
  </div>;
}

function ResendButton({seconds,busy,send,early}){
  return <Button type="button" size="xs" family="neutral" className="resend-button"
    disabled={busy||seconds>0} onClick={send}>
    {seconds?'Запросить новый через'+(early?' ':': ')+remainingTime(seconds):'Запросить новый код'}
  </Button>;
}

const alerts={address:'✉️',changed:'👤',session:'🔐',code:'✉️',expired:'✉️',email:'✉️',cookie:'🍪',delivery:'✉️',image:'📷',consent:'📄',name:'👤',slowDown:'⏱️',wait:'⏳',limit:'⏳',paused:'📨'};

// Когда пользователь начал с почты, поля меняются местами без пересоздания
// активного input. Берём координаты из раскладки, без сдвига экранной клавиатуры.
function useProfileMotion(step,emailFirst,expanded){
  const root=useRef(),previous=useRef(new Map());
  useLayoutEffect(()=>{
    const before=previous.current,next=new Map();
    previous.current=next;
    if(!root.current||!matchMedia('(prefers-reduced-motion:no-preference)').matches)return;
    const moves=[];
    for(const node of root.current.querySelectorAll('.float-field,.face-strip,.round-check')){
      const top=node.offsetTop;
      next.set(node,top);
      if(!before.has(node)||before.get(node)===top||!node.animate)continue;
      const offset=before.get(node)-top;
      moves.push(node.animate([{translate:'0 '+offset+'px'},{translate:'0 0'}],
        {duration:180,easing:'cubic-bezier(.22,.72,.16,1)'}));
    }
    return ()=>moves.forEach(move=>move.cancel());
  },[step,emailFirst,expanded]);
  return root;
}

function ProfileForm({initial,finish,account,setStep,step,publishing}){
  const original=useRef(initial).current;
  const [name,setName]=useState(initial?.name||''),[emoji,setEmoji]=useState(()=>initial?.emoji||guestEmoji());
  // Одобрение относится к конкретному файлу. Прежнее фото не получает его
  // при открытии профиля, изменении имени или отмене выбора нового файла.
  const [{photo,photoApproved},setAvatar]=useState(()=>({photo:initial?.photo||'',photoApproved:false}));
  const [candidate,setCandidate]=useState(''),[busy,setBusy]=useState(false);
  const [storageNotice,showStorageNotice]=useState('');
  const locked=busy||!!storageNotice||!!candidate;
  const [address,setAddress]=useState(initial&&account.ownerEmail||'');
  const [emailFirst,setEmailFirst]=useState(false);
  const email=normalizeEmail(address);
  const [agreement,setAgreement]=useState(false),[privacy,setPrivacy]=useState(false);
  function clearConsent(){setAgreement(false);setPrivacy(false);}
  const [challenge,setChallenge]=useState(null),[code,setCode]=useState('');
  const [until,setUntil]=useState(0),[seconds,tick]=useState(0);
  const [notice,setNotice]=useState(null),input=useRef();
  const active=useRef(0),running=useRef(false),redirectNotice=useRef();
  const login=step==='email'||step==='consent',confirm=step==='code'||step==='editCode';
  const changingIdentity=profileNeedsCode(original,name,emoji);
  const needsCode=login||changingIdentity;
  const targetStep=original?'editCode':'code';
  const scope=original?{editProfileId:original.id}:{};
  const waiting=needsCode&&seconds>0&&!challenge;
  const registration=!initial&&(step==='account'||!!name.trim());
  // Перед запросом кода нового пользователя показываем отдельный шаг
  // согласий. Вход по одной почте сразу переходит к подтверждению.
  const preview=registration&&step==='email';
  const photoEdit=!!initial&&(photoApproved||photo!==(original?.photo||''));
  const expanded=!initial&&((registration&&!preview)||(login&&emailFirst));
  const fields=useProfileMotion(step,login&&emailFirst,expanded);
  const missingConsent=registration&&!preview&&(!agreement||!privacy);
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
  async function choose(e){
    const file=e.currentTarget.files[0];
    if(!file||locked||running.current)return;
    e.currentTarget.value='';
    const version=active.current;
    setBusy(true);
    try{
      const preview=await avatarPhoto(file);
      if(version===active.current){setCandidate(preview);setNotice(null);}
    }catch{
      if(version===active.current)inform('Фото не загрузилось','image');
    }finally{setBusy(false);}
  }
  function approvePhoto(){
    setAvatar({photo:candidate,photoApproved:true});
    setCandidate('');
  }
  function removePhoto(){
    setAvatar({photo:'',photoApproved:false});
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
      if((confirm&&['consent','name','emoji','image','changed','address'].includes(error.reason))||error.status===401){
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
    if(locked||missingConsent||!enabled||(!confirm&&waiting))return;
    if(preview){
      if(!email){inform('Проверь адрес почты','email');return;}
      setStep('consent');
      return;
    }
    if(!confirm&&needsCode){
      if(challenge&&seconds&&challenge.email===email){
        setCode('');setNotice(null);setStep(targetStep);
        return;
      }
      return send();
    }
    if(confirm&&(!challenge||code.length!==6))return;
    run(async current=>{
      const details={name:name.trim(),emoji};
      if(details.name)Object.assign(details,profilePhotoUpdate(original,photo,'__PRIVACY_VERSION__',photoApproved));
      if(registration){
        details.agreement='__AGREEMENT_VERSION__';
        details.privacy='__PRIVACY_VERSION__';
      }
      const {warning,pending,user,created,reviewPhoto}=confirm
        ?await account.change('verify',{id:challenge.id,code,...scope,...details},photo,email)
        :await account.change('profile',{id:initial?.id,...details},photo);
      if(current()){
        setCode('');
        if(pending)setStep('account');
        else if(reviewPhoto&&!publishing)showStorageNotice(warning);
        else await finish(warning,user,created);
      }
    });
  }
  if(confirm)return <form className="code-form" noValidate onSubmit={submit}>
    <div className="verification-form form-scroll">
      <div className="code-recipient"><span>Отправили код на</span><strong>{address.trim()}</strong></div>
      <CodeInput value={code} input={input} locked={busy||!challenge} error={notice?.reason==='code'}
        onChange={value=>{setCode(value);setNotice(null);}}/>
      <ResendButton {...{busy,seconds,send}} early={notice?.reason==='wait'}/>
    </div>
    <ActionBar className="form-actions">
      {warning}
      <Button type="submit" family="static" className="primary-pill" loading={busy}
        disabled={busy||!challenge||code.length!==6} startIcon={<Glyph name="check" size={24}/>}>Продолжить</Button>
    </ActionBar>
  </form>;

  const invalid=['email','address','limit','paused','name','consent'].includes(notice?.reason);
  const label=waiting?'Повторить через '+remainingTime(seconds):login?
    (preview||!address.trim()||challenge&&seconds?'Продолжить':'Получить код'):
    initial?(changingIdentity||(!photoEdit&&notice?.reason!=='image')?'Продолжить':'Сохранить'):'Создать профиль';
  return <form className="profile-form" noValidate onSubmit={submit}>
    <div className="profile-fields form-scroll" ref={fields} data-email-first={login&&emailFirst} data-expanded={expanded} data-saved={!!storageNotice}>
      <AvatarEditor busy={locked} {...{emoji,photo,setEmoji,removePhoto,choose}}/>
      <FloatingField name="nickname" label={initial?'Меня зовут':login&&address&&!name?'Имя для нового профиля':'Как тебя зовут?'}
        autoComplete="nickname" showLabel={step!=='account'||!!initial} maxLength={40} required={!login} disabled={locked} value={name}
        aria-invalid={notice?.reason==='name'||undefined} onChange={e=>{
          if(!e.target.value.trim()){
            clearConsent();
            if(step==='consent')setStep('email');
          }
          setName(e.target.value);setNotice(null);
        }}/>
      {(login||initial)&&<FloatingField name="email" label={initial?'Почта профиля':'Напиши свою почту'}
        className="email-field" type="email" showLabel={false} readOnly={!!initial&&!!account.ownerEmail}
        aria-invalid={['email','address'].includes(notice?.reason)||undefined}
        inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
        required={needsCode} maxLength={254} disabled={locked} value={address} onChange={e=>{
          if(normalizeEmail(e.target.value)!==email)clearConsent();
          if(!address.trim()&&!name.trim())setEmailFirst(!!e.target.value);
          if(!e.target.value)setEmailFirst(false);
          setAddress(e.target.value);setNotice(null);setChallenge(null);setUntil(0);tick(0);
        }}/>}
      {registration&&!preview&&<>
        <Checkbox name="agreement" required checked={agreement} disabled={busy} onChange={e=>setAgreement(e.target.checked)}>
          Принимаю <DocumentLink id="agreement">пользовательское соглашение</DocumentLink>
        </Checkbox>
        <Checkbox name="privacy" required checked={privacy} disabled={busy} onChange={e=>setPrivacy(e.target.checked)}>
          Ознакомился с <DocumentLink id="privacy">политикой конфиденциальности</DocumentLink>
        </Checkbox>
      </>}
    </div>
    <ActionBar className="form-actions">
      {storageNotice?<Fragment>
        <Notification message={storageNotice} emoji="📷" duration={0}/>
        <Button key="acknowledge" autoFocus type="button" className="primary-pill" onClick={()=>setStep('view')}
          endIcon={<Glyph name="check" size={24}/>}>Готово</Button>
      </Fragment>:<Fragment>
        {warning}
        <Button family="static" className="primary-pill" type="submit" loading={busy}
          disabled={!enabled||locked||invalid||missingConsent||waiting||(needsCode&&!address.trim())||(!login&&!name.trim())}
          endIcon={<Glyph name="arrow-right" size={24}/>}>{label}</Button>
      </Fragment>}
    </ActionBar>
    {candidate&&<AvatarConsent candidate={candidate} approve={approvePhoto} cancel={()=>setCandidate('')}/>}
  </form>;
}

function LogoutSheet({close,onLogout}){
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
      <h2>Выйти из профиля?</h2>
      <p>Для повторного входа понадобится код из письма.</p>
      {error&&<InlineAlert>{error}</InlineAlert>}
      <Button fullWidth family="danger" disabled={busy} loading={busy} onClick={logout}>Выйти</Button>
      <Button fullWidth family="neutral" disabled={busy} onClick={hide}>Отмена</Button>
    </div>}
  </BottomSheet>;
}

export function ProfileMenu({onLogout}){
  const [confirm,setConfirm]=useState(false);
  return <>
    <ContextMenu label="Настройки профиля" triggerClass="profile-options" items={[
      {label:'Правила и документы',icon:'document-text',href:'/requisites.html'},
      ...(onLogout?[{label:'Выйти из профиля',icon:'logout',danger:true,onClick:()=>setConfirm(true)}]:[])
    ]}/>
    {confirm&&<LogoutSheet close={()=>setConfirm(false)} onLogout={onLogout}/>}
  </>;
}

function ProfileEvents({status,created,go}){
  if(status)return <InlineAlert>{status}</InlineAlert>;
  if(!created.length)return <EmptyState compact emoji="🗓️" title="У тебя пока нет встреч"/>;
  return <div className="profile-meetings">
    {created.map(item=><div key={item.id} className="profile-event"><Meeting item={item} go={go} own/></div>)}
  </div>;
}

export function Profile({account,profile,created,go,newDraft,notify,step,setStep,status,finishProfile,publishing,resume}){
  const user=account.user,person=user||profile;
  const pending=!!account.expires&&!user;
  const editing=step==='account'||step==='editCode';
  if(step!=='view')return <ProfileForm key={editing&&user?user.id:'email'}
    initial={editing?user:null} {...{account,step,setStep,publishing}}
    finish={(warning,verified,created)=>{
      if(verified&&(publishing||step==='code'||!user))return finishProfile(verified,warning,created);
      setStep('view');notify(warning||'Профиль обновлён');
    }}/>;
  if(pending)return <section className="profile-body pending-profile">
    <EmptyState emoji="📬" title="Почта подтверждена" caption="Осталось указать имя для нового профиля."/>
    <ActionBar className="profile-create"><Button fullWidth family="neutral" onClick={()=>setStep('account')}>Указать имя</Button></ActionBar>
  </section>;
  return <section className="profile-body">
    <div className="profile-content form-scroll">
      <div className="profile-summary">
        <Avatar person={person} large/>
        <h3>{person?<Author person={person}/>:'Гость'}</h3>
        {user&&account.ownerEmail&&<span className="profile-email">{account.ownerEmail}</span>}
        {enabled&&!account.checking&&!account.error&&<Button className="profile-edit" family="neutral" size="xs"
          startIcon={user?<Glyph name="pen" size={20}/>:undefined} onClick={()=>setStep(user?'account':'email')}>
          {user?'Изменить профиль':'Войти или создать профиль'}</Button>}
      </div>
      {user&&<ProfileEvents {...{status,created,go}}/>}
    </div>
    <ActionBar className="profile-create">
      {account.error&&<Notification message="Нет связи с сервисом входа" emoji="🔒" duration={0}/>}
      {account.checking&&<Notification message="Проверяем вход…" emoji="⏳" duration={0}/>}
      {account.error&&<Button fullWidth className="profile-retry" family="neutral" onClick={account.refresh}>Повторить проверку</Button>}
      <CreateButton key={user?.id} newDraft={newDraft} resume={resume}/>
    </ActionBar>
  </section>;
}
