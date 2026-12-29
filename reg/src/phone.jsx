import {createElement,Fragment,useLayoutEffect,useRef,useState} from '../vendor/ui.js';
import {Checkbox,CodeInput} from './verification.jsx';
import {compact} from './ui.jsx';
import {api} from './api.mjs';
import {Button,InlineAlert} from './product.jsx';
import {BottomSheet} from './sheets.jsx';
import {Glyph} from './person.jsx';
import {contactForm,telegramAccess,telegramErrors,validBinding,validTelegramLink,watchTelegramDelivery} from './contact-fields.mjs';
import telegram from './icons/telegram-share.svg';
import {TelegramSaveEmail} from './telegram-save-email.jsx';

export function MessengerIcon(){
  return <span className="share-icons messenger-icon" aria-hidden="true">
    <span><img src={telegram} alt=""/></span>
  </span>;
}

function TelegramCheck({owner,close,done}){
  const [link,setLink]=useState(null),[delivery,setDelivery]=useState('');
  const [deliveryError,setDeliveryError]=useState('');
  const opened=!!delivery;
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [code,setCode]=useState('');
  const input=useRef(),pending=useRef(),active=useRef();
  const [cancelling,setCancelling]=useState(false);
  const locked=busy||cancelling;
  function revoke(){
    const target=active.current;
    active.current=null;
    if(target)return api.telegramCancel(target.owner,target.challenge);
  }
  function restart(message=''){
    revoke()?.catch(()=>{});
    setLink(null);setDelivery('');setDeliveryError('');setCode('');setError(message);
  }
  function openBot(event){
    if(locked||!active.current){event.preventDefault();return;}
    if(!opened||delivery==='unavailable'){setDelivery('waiting');setDeliveryError('');}
  }
  async function cancel(exit){
    if(pending.current)return;
    const target=active.current;
    if(!target){exit?.();return;}
    const controller=new AbortController();
    pending.current=controller;
    setCancelling(true);setError('');
    try{
      if((await revoke())?.ok!==true)throw Error();
      if(controller.signal.aborted)return;
      if(exit){exit(close);return;}
      restart();
    }catch{
      if(controller.signal.aborted)return;
      active.current=target;
      setError('Отмену не удалось подтвердить. Повтори попытку. Ссылка действует до пяти минут.');
    }
    pending.current=null;
    setCancelling(false);
  }
  useLayoutEffect(()=>{
    // Уход со страницы и закрытие шторки не должны оставлять рабочую ссылку.
    // Смена вкладки для перехода к боту сама по себе не считается отменой.
    function dispose(){
      pending.current?.abort();
      revoke()?.catch(()=>{});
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
    if(!link||locked)return;
    const timer=setTimeout(()=>restart(telegramErrors.telegramExpired),Math.max(0,link.expires-Date.now()));
    return ()=>clearTimeout(timer);
  },[link,locked]);
  useLayoutEffect(()=>{
    if(!link||locked||delivery!=='waiting')return;
    return watchTelegramDelivery({
      expires:link.expires,
      read:signal=>api.telegramDelivery(owner,link.challenge,signal),
      finish(state,message){
        if(pending.current)return;
        if(state==='expired')return restart(telegramErrors.telegramExpired);
        if(state==='missingUsername')return restart(telegramErrors.telegramMissing);
        if(state==='failed')return restart('Не удалось отправить код. Начни подключение заново.');
        if(state==='unavailable')setDeliveryError(message||telegramErrors.telegramUnavailable);
        setDelivery(state);
      }
    });
  },[link,owner,locked,delivery]);
  async function request(exit){
    if(pending.current||link&&code.length!==6)return;
    const controller=new AbortController();
    pending.current=controller;
    const {signal}=controller;
    setBusy(true);setError('');
    try{
      if(!link){
        // Если «Назад» нажали во время создания ссылки, дождёмся её ID для отзыва.
        const next=await api.telegramStart(owner);
        if(!validTelegramLink(next))throw Error(telegramErrors.telegramUnavailable);
        active.current={owner,challenge:next.challenge};
        if(signal.aborted){revoke()?.catch(()=>{});return;}
        setLink(next);
      }else{
        const verified=await api.telegramCheck(owner,link.challenge,code,signal);
        if(signal.aborted)return;
        if(!validBinding(verified))throw Error(telegramErrors.telegramExpired);
        active.current=null;
        exit(()=>{if(!signal.aborted)done(verified);});
        return;
      }
    }catch(e){
      if(signal.aborted)return;
      if(link&&['telegramExpired','telegramTaken','telegramMissing','telegramRequired'].includes(e.code)){
        restart(e.message);
      }
      setCode('');setError(e.message);
    }
    pending.current=null;
    setBusy(false);
  }
  return <BottomSheet label="Подтверждение Telegram" close={close} centered={!compact.matches} busy={locked}>
    {(_,exit)=><section className="action-sheet telegram-check" onKeyDown={e=>{
      if(e.key==='Enter'&&e.target===input.current){e.preventDefault();e.stopPropagation();request(exit);}
    }}>
      <div className="illustration"><MessengerIcon/></div>
      <h2>{link?'Код из Telegram':'Подключить Telegram?'}</h2>
      {link?<Fragment>
        <p aria-live="polite">{delivery==='accepted'?'Telegram принял код к отправке. Введи шесть цифр из сообщения.':
          delivery==='unavailable'?'Если код уже пришёл, введи его здесь.':
          opened?'Нажми «Старт» в чате с ботом и вернись на сайт.':'Открой бота и нажми «Старт». Вернись сюда и введи шесть цифр из сообщения.'}</p>
        <a href={link.url} className="product-button box-button" data-box-control="" data-full="true"
          data-family={opened?'neutral':'static'} data-size="l" data-appearance="soft"
          target="_blank" rel="noopener noreferrer" onClick={openBot} onAuxClick={openBot}>
          Открыть бота <Glyph name="arrow-right" size={24}/>
        </a>
        {opened&&<CodeInput value={code} input={input} locked={locked} error={!!error} label="Код из Telegram"
          onChange={value=>{setError('');setCode(value);}}/>}
      </Fragment>:<p>
        Бот проверит твой аккаунт и передаст «Тусовке» его идентификатор и имя пользователя.
        Telegram может обработать данные за пределами России.{' '}
        <a href="/requisites.html#telegram-check" rel="noopener noreferrer" target="_blank">Условия проверки</a>
      </p>}
      <InlineAlert>{error||deliveryError}</InlineAlert>
      {(!link||opened)&&<Button fullWidth loading={busy} disabled={cancelling||!!link&&code.length!==6}
        onClick={()=>request(exit)}>{link?'Подтвердить':'Согласен, подключить'}</Button>}
      {opened&&<Button family="neutral" size="xs" disabled={locked} onClick={()=>cancel()}>Начать заново</Button>}
      <Button family="neutral" fullWidth loading={cancelling} disabled={locked} onClick={()=>cancel(exit)}>Отмена</Button>
    </section>}
  </BottomSheet>;
}

function ContactFields({account,owner,draft,saved,change,form,meeting,disabled,available}){
  const [emailOpen,setEmailOpen]=useState(false);
  const [open,setOpen]=useState(false);
  const sharing=draft.shareTelegram===true;
  const checked=form.telegram;
  const connect=available&&(!meeting||sharing&&!checked);
  const fromProfile=!!saved.telegram;
  const reset=()=>change({binding:null,unlink:false,confirmed:false,saveTelegram:false});
  return <div className="contact-fields" role="group" aria-label={meeting?'Связь с участниками':'Контакты'}>
    <h4>{meeting?'Связь с участниками':'Контакты'} <small>Необязательно</small></h4>
    {meeting&&<label className="contact-switch" data-box-control="">
      <MessengerIcon/>
      <span>Telegram{checked&&<small>@{checked}</small>}</span>
      <input type="checkbox" role="switch" checked={sharing} disabled={disabled}
        aria-label="Показать Telegram участникам" onChange={event=>change({
          shareTelegram:event.target.checked,binding:null,saveTelegram:false,confirmed:false
        })}/>
    </label>}
    {!meeting&&checked&&<div className="telegram-summary">
      <MessengerIcon/><span>@{checked}</span>
    </div>}
    {form.expired&&<InlineAlert>{telegramErrors.telegramExpired}</InlineAlert>}
    {connect&&!draft.unlink&&<Button family="neutral" fullWidth startIcon={checked?null:<MessengerIcon/>}
      disabled={disabled} onClick={()=>setOpen(true)}>
      {checked?'Сменить Telegram':'Подключить Telegram'}
    </Button>}
    {open&&<TelegramCheck owner={owner} close={()=>setOpen(false)} done={binding=>{
      setOpen(false);change({binding,unlink:false,confirmed:false,saveTelegram:false});
    }}/>}
    {draft.binding&&<Button size="xs" family="neutral" disabled={disabled} onClick={reset}>
      {fromProfile?'Отменить замену':'Сбросить'}
    </Button>}
    {!meeting&&fromProfile&&!draft.binding&&<Button size="xs" family={draft.unlink?'neutral':'danger'}
      disabled={disabled} onClick={()=>change({unlink:!draft.unlink,confirmed:false})}>
      {draft.unlink?'Отменить отключение':'Отключить Telegram'}
    </Button>}
    {meeting&&sharing&&checked&&!fromProfile&&<Checkbox name="saveTelegram" checked={!!draft.saveTelegram}
      disabled={disabled} onChange={event=>{
        const saveTelegram=event.target.checked;
        change({saveTelegram,confirmed:false,approval:null});
        setEmailOpen(saveTelegram);
      }}>
      Сохранить Telegram в профиле для следующих встреч
    </Checkbox>}
    {form.needsEmail&&checked&&<Button type="button" disabled={disabled} fullWidth family="neutral"
      onClick={()=>setEmailOpen(true)}>Подтвердить по почте</Button>}
    {form.needsEmail&&checked&&emailOpen&&<TelegramSaveEmail account={account} binding={draft.binding}
      close={()=>setEmailOpen(false)} done={approval=>{setEmailOpen(false);change({approval});}}/>}
    {form.consent&&checked&&<Checkbox name={meeting?'meeting-contacts':'profile-contacts'} checked={!!draft.confirmed}
      disabled={disabled} required onChange={event=>change({confirmed:event.target.checked})}>
      {meeting?'Разрешаю показать мой Telegram участникам до завершения встречи. ':
        'Разрешаю сохранить Telegram в профиле. '}
      {meeting&&!fromProfile&&!draft.saveTelegram?'Галочка будет видна всем только в этой встрече. ':
        'Галочку в профиле и на встречах увидят все. '}
      <a href="/requisites.html#contacts" target="_blank" rel="noopener noreferrer">Условия</a>
    </Checkbox>}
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
