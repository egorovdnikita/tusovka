import {createElement,Fragment,useLayoutEffect,useRef,useState} from '../vendor/ui.js';
import {Checkbox,CodeInput} from './verification.jsx';
import {compact} from './ui.jsx';
import {api} from './api.mjs';
import {Button,IconButton,InlineAlert} from './product.jsx';
import {BottomSheet} from './sheets.jsx';
import {Glyph} from './person.jsx';
import {FluentEmoji} from './fluent-emoji.jsx';
import {contactForm,telegramAccess,telegramErrors,validBinding,validTelegramLink,watchTelegramDelivery} from './contact-fields.mjs';
import {shareTelegram,telegramFailure,telegramPrompt,unlinkTelegram} from './telegram-ui.mjs';
import telegram from './icons/telegram-share.svg';
import {TelegramSaveEmail} from './telegram-save-email.jsx';

export function MessengerIcon(){
  return <span className="messenger-icon" aria-hidden="true"><img src={telegram} alt=""/></span>;
}

function TelegramCheck({owner,close,done}){
  const [link,setLink]=useState(null),[delivery,setDelivery]=useState('');
  const [failure,setFailure]=useState(null),[error,setError]=useState('');
  const [busy,setBusy]=useState(false),[code,setCode]=useState('');
  const input=useRef(),pending=useRef(),active=useRef();
  const opened=!!delivery;
  function revoke(){
    const target=active.current;
    active.current=null;
    if(target)api.telegramCancel(target.owner,target.challenge).catch(()=>{});
  }
  function reset(){
    revoke();
    setLink(null);setDelivery('');setCode('');setError('');setFailure(null);
  }
  async function cancel(exit){
    if(pending.current)return;
    const target=active.current;
    if(!target){exit?.();return;}
    const controller=new AbortController();
    pending.current=controller;setBusy(true);setError('');
    try{
      const result=await api.telegramCancel(target.owner,target.challenge);
      if(controller.signal.aborted)return;
      if(result?.ok!==true)throw Error();
      active.current=null;
      if(exit){exit(close);return;}
      reset();
    }catch{
      if(controller.signal.aborted)return;
      setError('Отмену не удалось подтвердить. Повтори попытку. Ссылка действует до пяти минут.');
    }
    pending.current=null;setBusy(false);
  }
  function fail(reason,canResume=false){
    const issue=telegramFailure(reason,canResume);
    if(!issue)return false;
    if(!issue.resume)reset();
    setCode('');setFailure(issue);
    return true;
  }
  function openBot(event){
    if(busy||!active.current||Date.now()>=link.expires){
      event.preventDefault();
      if(!busy)fail('telegramExpired');
      return;
    }
    if(!opened||delivery==='unavailable')setDelivery('waiting');
  }
  useLayoutEffect(()=>{
    // Закрытие, в том числе крестиком или свайпом, отзывает неиспользованную ссылку.
    // Смена вкладки для перехода к боту сама по себе не считается отменой.
    function dispose(){
      pending.current?.abort();
      revoke();
    }
    function leave(){dispose();close();}
    window.addEventListener('popstate',leave);
    window.addEventListener('pagehide',leave);
    return ()=>{
      window.removeEventListener('popstate',leave);
      window.removeEventListener('pagehide',leave);
      dispose();
    };
  },[]);
  useLayoutEffect(()=>{
    if(!link||busy)return;
    const timer=setTimeout(()=>fail('telegramExpired'),Math.max(0,link.expires-Date.now()));
    return ()=>clearTimeout(timer);
  },[link,busy]);
  useLayoutEffect(()=>{
    if(!link||busy||failure||delivery!=='waiting')return;
    let serviceError;
    return watchTelegramDelivery({
      expires:link.expires,
      read:signal=>api.telegramDelivery(owner,link.challenge,signal).catch(e=>{
        if(e.status&&e.code!=='telegramUnavailable')serviceError=e;
        throw e;
      }),
      finish(state){
        if(pending.current)return;
        if(state==='expired')return fail('telegramExpired');
        if(state==='missingUsername')return fail('telegramMissing');
        if(state==='failed')return fail('telegramUnavailable');
        setDelivery(state);
        if(state==='unavailable'){
          if(serviceError)setError(serviceError.message);
          else fail('telegramUnavailable',Date.now()<link.expires);
        }
      }
    });
  },[link,owner,busy,delivery,failure]);
  async function request(exit){
    if(pending.current||link&&(!opened||code.length!==6))return;
    if(link&&Date.now()>=link.expires){fail('telegramExpired');return;}
    const controller=new AbortController();
    pending.current=controller;
    const {signal}=controller;
    setBusy(true);setError('');setFailure(null);
    try{
      if(!link){
        // При выходе во время создания ссылки дождёмся её ID для отзыва.
        const next=await api.telegramStart(owner);
        if(!validTelegramLink(next))throw Object.assign(Error(),{code:'telegramUnavailable'});
        active.current={owner,challenge:next.challenge};
        if(signal.aborted){revoke();return;}
        setLink(next);
      }else{
        const verified=await api.telegramCheck(owner,link.challenge,code,signal);
        if(signal.aborted)return;
        if(!validBinding(verified))throw Object.assign(Error(),{code:'telegramExpired'});
        active.current=null;
        exit(()=>{if(!signal.aborted)done(verified);});
        return;
      }
    }catch(e){
      if(signal.aborted)return;
      if(!fail(e.code,!!link&&Date.now()<link.expires)){
        setCode('');setError(e.message);
      }
    }
    pending.current=null;
    setBusy(false);
  }
  const {title,hint}=telegramPrompt(link,opened,code,failure);
  return <BottomSheet label={title} close={close} centered={!compact.matches} busy={busy}>
    {(_,exit)=><section className="action-sheet telegram-check" onKeyDown={e=>{
      if(e.key==='Enter'&&e.target===input.current){e.preventDefault();e.stopPropagation();request(exit);}
    }}>
      <div className="illustration"><FluentEmoji symbol={failure?.illustration||(opened?'📨':'📲')}/></div>
      <div className="sheet-copy" aria-live="polite">
        <h2>{title}</h2>
        <p>{hint}{!failure&&!opened&&'.'}{!link&&!failure&&<Fragment>{' '}
          <a href="/requisites.html#telegram-check" rel="noopener noreferrer" target="_blank">Условия проверки</a>
        </Fragment>}</p>
      </div>
      {!failure&&opened&&<CodeInput value={code} input={input} locked={busy} error={!!error}
        label="Код из Telegram" onChange={value=>{setError('');setCode(value);}}/>}
      <InlineAlert>{error}</InlineAlert>
      <div className="sheet-actions">
        {failure?<Button fullWidth disabled={busy} onClick={()=>failure.resume?setFailure(null):request(exit)}>
          {failure.action}
        </Button>:<Fragment>
          {(!link||opened)&&<Button fullWidth loading={busy} disabled={!!link&&code.length!==6}
            onClick={()=>request(exit)}>{link?'Подтвердить':'Согласен, подключить'}</Button>}
          {link&&<a href={link.url} className="product-button box-button" data-box-control="" data-full="true"
            data-family={opened?'neutral':'static'} data-size="l" data-appearance="soft"
            target="_blank" rel="noopener noreferrer" aria-disabled={busy} onClick={openBot} onAuxClick={openBot}>
            {opened&&<MessengerIcon/>}Открыть бота
          </a>}
          {opened&&<Button family="neutral" fullWidth disabled={busy} startIcon={<Glyph name="refresh" size={24}/>}
            onClick={()=>cancel()}>Начать заново</Button>}
        </Fragment>}
        {(!opened||failure)&&<Button family="neutral" fullWidth disabled={busy} onClick={()=>cancel(exit)}>Отмена</Button>}
      </div>
    </section>}
  </BottomSheet>;
}

function TelegramConsent({title,children,...props}){
  return <Checkbox {...props}>
    <span>{title}</span>
    <small>{children}{' '}<a href="/requisites.html#contacts" target="_blank" rel="noopener noreferrer">Условия</a></small>
  </Checkbox>;
}

function ContactFields({account,owner,draft,saved,change,form,meeting,disabled,available}){
  const [emailOpen,setEmailOpen]=useState(false);
  const [open,setOpen]=useState(false);
  const sharing=draft.shareTelegram===true;
  const checked=form.telegram;
  const fromProfile=!!saved.telegram;
  const username=draft.unlink?saved.telegram:checked;
  const Row=meeting&&checked?'label':'div';
  return <div className="contact-fields" role="group" aria-label="Связь с участниками">
    <h4>Связь с участниками <small>Необязательно</small></h4>
    <Row className="telegram-summary">
      <MessengerIcon/>
      <span>Telegram{username&&<small>@{username}</small>}</span>
      {draft.unlink?<Button size="xs" family="neutral" disabled={disabled}
        onClick={()=>change(unlinkTelegram(false))}>Отменить</Button>:checked?(meeting?<input type="checkbox" className="contact-switch" role="switch"
        checked={sharing} disabled={disabled} aria-label="Показать Telegram участникам"
        onChange={event=>change(shareTelegram(event.target.checked))}/>:
        <IconButton className="telegram-remove" icon={<Glyph name="trash" size={24}/>}
          aria-label={fromProfile?'Отключить Telegram':'Отменить подключение Telegram'} disabled={disabled}
          onClick={()=>change(unlinkTelegram(fromProfile))}/>):available&&
        <Button size="xs" disabled={disabled} onClick={()=>setOpen(true)}>Подключить</Button>}
    </Row>
    {draft.unlink&&<small role="status">Telegram отключится после сохранения.</small>}
    {form.expired&&<Fragment>
      <InlineAlert>{telegramErrors.telegramExpired}</InlineAlert>
      <Button size="xs" family="neutral" disabled={disabled}
        onClick={()=>change({...unlinkTelegram(false),shareTelegram:false})}>Сбросить</Button>
    </Fragment>}
    {open&&<TelegramCheck owner={owner} close={()=>setOpen(false)} done={binding=>{
      setOpen(false);change({binding,unlink:false,shareTelegram:meeting,confirmed:false,saveTelegram:false});
    }}/>}
    {meeting&&sharing&&checked&&!fromProfile&&<TelegramConsent name="saveTelegram" title="Сохранить Telegram в профиле"
      checked={!!draft.saveTelegram} disabled={disabled} onChange={event=>{
        const saveTelegram=event.target.checked;
        change({saveTelegram,approval:null});
        setEmailOpen(saveTelegram);
      }}>
      Галочку в профиле и на встречах увидят все.
    </TelegramConsent>}
    {form.needsEmail&&checked&&<Button type="button" disabled={disabled} fullWidth family="neutral"
      onClick={()=>setEmailOpen(true)}>Подтвердить по почте</Button>}
    {form.needsEmail&&checked&&emailOpen&&<TelegramSaveEmail account={account} binding={draft.binding}
      close={()=>setEmailOpen(false)} done={approval=>{setEmailOpen(false);change({approval});}}/>}
    {form.consent&&checked&&<TelegramConsent name={meeting?'meeting-contacts':'profile-contacts'}
      title={meeting?'Показать Telegram участникам':'Сохранить Telegram в профиле'}
      checked={!!draft.confirmed} disabled={disabled} required onChange={event=>change({confirmed:event.target.checked})}>
      {meeting&&!fromProfile&&!draft.saveTelegram?'Галочка будет видна всем только в этой встрече. ':
        'Галочку в профиле и на встречах увидят все. '}
      {meeting&&'Контакт доступен до завершения встречи. '}
    </TelegramConsent>}
  </div>;
}

// После смены владельца, сеанса или контакта не переносим прежнее разрешение.
export function useContactFields(account,{meeting=false,visible=true,disabled=false,onChange}={}){
  const [state,setState]=useState(null);
  const saved=account.contacts||{};
  const owner=account.user?.id;
  const access=visible&&telegramAccess(account,meeting);
  const available=access==='connect';
  const scope=access?[owner,account.expires,saved.revision,access].join(':'):'';
  const draft=scope&&state?.scope===scope?state:{};
  useLayoutEffect(()=>{setState(null);},[scope]);
  useLayoutEffect(()=>{
    const expires=draft.binding?.expires;
    if(!expires)return;
    const timer=setTimeout(()=>setState(prev=>prev&&{...prev,confirmed:false}),Math.max(0,expires-Date.now()));
    return ()=>clearTimeout(timer);
  },[draft.binding]);
  function change(patch){
    setState({...draft,...patch,scope,...('binding' in patch?{approval:null}:{})});
    onChange?.();
  }
  const form=contactForm(scope?saved:{},draft,meeting);
  return {...form,reset:()=>setState(null),revoke:()=>setState(prev=>prev&&{...prev,confirmed:false}),fields:scope?
    <ContactFields key={scope} {...{account,owner,draft,saved,change,form,meeting,disabled,available}}/>:null};
}
