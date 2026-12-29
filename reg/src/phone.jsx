import {createElement,Fragment,useEffect,useLayoutEffect,useRef,useState} from '../vendor/ui.js';
import {api} from './api.mjs';
import {remainingTime} from './email-address.js';
import {FluentEmoji} from './fluent-emoji.jsx';
import {Button,InlineAlert} from './product.jsx';
import {BottomSheet} from './sheets.jsx';
import {compact,FloatingField} from './ui.jsx';
import {Checkbox,CodeInput,ResendButton} from './verification.jsx';

function mobile(value){
  const digits=value.replace(/[\s()\-‐‑–]/gu,'');
  return /^(?:\+7|7|8)?9\d{9}$/.test(digits)?'+7'+digits.slice(-10):'';
}

export function displayNumber(number){
  return number?.replace(/^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/,'+7 $1 $2-$3-$4')||'';
}

export function PhoneSettings({user,phone,...props}){
  if(!user?.id||!phone)return null;
  // При смене профиля или привязанного номера не переносим ввод и согласие.
  return <PhoneSheet key={user.id+':'+phone.revision+':'+phone.enabled}
    profileId={user.id} phone={phone} {...props}/>;
}

function PhoneSheet({profileId,phone,close,refresh,notify}){
  const [text,setText]=useState(''),[consent,setConsent]=useState(false);
  const [challenge,setChallenge]=useState(null),[code,setCode]=useState('');
  const [confirm,setConfirm]=useState(false),[error,setError]=useState(null);
  const [until,setUntil]=useState(0),[now,setNow]=useState(Date.now);
  const [busy,setBusy]=useState('');
  const input=useRef(),pending=useRef(false),active=useRef(true);
  const number=mobile(text),linked=!!phone.number;
  const seconds=Math.max(0,Math.ceil((until-now)/1000));
  const expired=challenge&&now>=challenge.expires;
  const deadline=Math.max(until,challenge?.expires||0);
  const title=confirm?'Отвязать номер?':linked?'Номер привязан':challenge?'Код из СМС':'Привязать номер';
  useLayoutEffect(()=>{
    active.current=true;
    return ()=>{active.current=false;};
  },[]);
  useEffect(()=>{
    if(!deadline)return;
    function tick(){
      const time=Date.now();
      setNow(time);
      if(time>=deadline)clearInterval(timer);
    }
    const timer=setInterval(tick,1000);
    tick();
    return ()=>clearInterval(timer);
  },[deadline]);
  useEffect(()=>{if(expired)setCode('');},[expired]);

  function editNumber(){
    setChallenge(null);setCode('');setConsent(false);setError(null);
  }
  function finish(exit,message,emoji){
    exit(()=>{close();notify(message,3000,emoji);refresh();});
  }
  async function run(action,exit){
    if(pending.current||!active.current)return;
    if(action==='remove'){
      if(!linked||!confirm||!phone.revision)return;
    }else{
      if(linked||!phone.enabled||!number||!consent)return;
      if(action==='send'&&until>Date.now())return;
      if(action==='verify'&&(!challenge||challenge.expires<=Date.now()||!/^\d{6}$/.test(code)))return;
    }
    pending.current=true;setBusy(action);setError(null);
    try{
      if(action==='send'){
        const next=await api.phoneStart(profileId,number);
        if(!active.current)return;
        const time=Date.now();
        setNow(time);setUntil(time+next.retryAfter*1000);
        setCode('');setChallenge({id:next.id,expires:time+5*60*1000});
        input.current?.focus({preventScroll:true});
      }else{
        if(action==='remove')await api.phoneRemove(profileId,phone.revision);
        else await api.phoneVerify(profileId,challenge.id,number,code);
        if(active.current)finish(exit,action==='remove'?'Номер отвязан':'Номер привязан','✅');
        return;
      }
    }catch(e){
      if(!active.current)return;
      if(['profile','account','phoneChanged','phonePaused'].includes(e.code)){
        finish(exit,e.message);
        return;
      }
      if(Number(e.retryAfter)>0){
        const time=Date.now();
        setNow(time);setUntil(prev=>Math.max(prev,time+Number(e.retryAfter)*1000));
      }
      if(e.code==='phoneTaken')editNumber();
      if(e.code==='phoneExpired')setChallenge(prev=>prev&&{...prev,expires:0});
      if(e.code==='phoneCode'){setCode('');input.current?.focus({preventScroll:true});}
      setError(e);
    }
    pending.current=false;setBusy('');
  }

  return <BottomSheet label={title} centered={!compact.matches} busy={!!busy} close={close}>
    {(hide,exit)=><form className="action-sheet phone-settings" autoComplete="off" noValidate
      onSubmit={e=>{e.preventDefault();if(!linked)run(challenge?'verify':'send',exit);}}>
      <div className="illustration"><FluentEmoji symbol="📲"/></div>
      <h2 aria-live="polite">{title}</h2>
      {linked?<Fragment>
        <strong>{displayNumber(phone.number)}</strong>
        {confirm&&<p>Контакт исчезнет из встреч. Номер можно будет привязать заново.</p>}
        <InlineAlert>{error?.message}</InlineAlert>
        {confirm?<Fragment>
          <Button fullWidth family="neutral" disabled={!!busy} onClick={()=>{setConfirm(false);setError(null);}}>Отмена</Button>
          <Button fullWidth family="danger" loading={!!busy} disabled={!phone.revision}
            onClick={()=>run('remove',exit)}>Да, отвязать</Button>
        </Fragment>:<Fragment>
          <Button fullWidth onClick={hide}>Готово</Button>
          <Button fullWidth family="danger" onClick={()=>setConfirm(true)}>Отвязать номер</Button>
        </Fragment>}
      </Fragment>:!phone.enabled?<Fragment>
        <p>Сейчас привязать номер нельзя. Попробуй позже.</p>
        <Button fullWidth onClick={hide}>Понятно</Button>
      </Fragment>:challenge?<Fragment>
        <div className="code-recipient"><span>Отправили код на</span><strong>{displayNumber(number)}</strong></div>
        <CodeInput label="Код из СМС" value={code} input={input} locked={!!busy||!!expired}
          error={error?.code==='phoneCode'} onChange={value=>{setCode(value);setError(null);}}/>
        <p>{expired?'Код истёк. Запроси новый.':'Код действует 5 минут.'}</p>
        <InlineAlert>{error?.code!=='phoneExpired'&&error?.message}</InlineAlert>
        <ResendButton seconds={seconds} busy={!!busy} send={()=>run('send',exit)}/>
        <Button fullWidth type="submit" loading={busy==='verify'} disabled={!!busy||!!expired||code.length!==6}>Подтвердить</Button>
        <Button fullWidth family="neutral" disabled={!!busy} onClick={editNumber}>Изменить номер</Button>
      </Fragment>:<Fragment>
        <FloatingField id="profile-mobile" label="Мобильный телефон" placeholder="+7 9XX XXX-XX-XX" showLabel={false}
          type="tel" inputMode="tel" autoComplete="off" maxLength={32} required value={text} disabled={!!busy}
          aria-invalid={error?.code==='phone'||undefined}
          onBlur={()=>{if(text&&!number)setError({code:'phone',message:'Проверь мобильный номер. Он должен начинаться с +7 9.'});}}
          onChange={e=>{setText(e.target.value);setError(null);}}/>
        <Checkbox name="phone" checked={consent} disabled={!!busy} required onChange={e=>setConsent(e.target.checked)}>
          Даю согласие на <a href="/requisites.html#phone" target="_blank" rel="noopener noreferrer">обработку номера для связи</a> и его передачу в SMS Aero для отправки СМС с кодом.
        </Checkbox>
        <InlineAlert>{error?.message}</InlineAlert>
        <Button fullWidth type="submit" loading={busy==='send'} disabled={!!busy||!consent||!number||seconds>0}>
          {seconds?'Повторить через '+remainingTime(seconds):'Получить код'}
        </Button>
      </Fragment>}
    </form>}
  </BottomSheet>;
}
