import {createElement,Fragment,useLayoutEffect,useRef,useState} from '../vendor/ui.js';
import {normalizeEmail} from './email-address.js';
import {FluentEmoji} from './fluent-emoji.jsx';
import {Button,InlineAlert} from './product.jsx';
import {BottomSheet} from './sheets.jsx';
import {compact,FloatingField} from './ui.jsx';
import {CodeInput,ResendButton} from './verification.jsx';

export function TelegramSaveEmail({account,binding,close,done}){
  const [entered,setEntered]=useState('');
  const [challenge,setChallenge]=useState(null),[code,setCode]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [until,setUntil]=useState(0),[seconds,setSeconds]=useState(0);
  const input=useRef(),active=useRef(false),mounted=useRef(true);
  const email=normalizeEmail(account.ownerEmail||entered);
  const editProfileId=account.user.id;
  const label=challenge?'Код из почты':'Сохранить Telegram в профиле?';
  useLayoutEffect(()=>()=>{mounted.current=false;},[]);
  useLayoutEffect(()=>{
    if(!until)return;
    const tick=()=>{
      const left=Math.max(0,Math.ceil((until-Date.now())/1000));
      setSeconds(left);
      if(!left)setUntil(0);
    };
    tick();
    const timer=setInterval(tick,500);
    return ()=>clearInterval(timer);
  },[until]);
  async function request(exit){
    if(active.current||Date.now()>=binding.expires)return;
    if(exit?code.length!==6||!challenge:!email||seconds>0)return;
    active.current=true;setBusy(true);setError('');
    try{
      if(!exit){
        const next=await account.start({email,editProfileId});
        if(!mounted.current)return;
        setChallenge(next);setCode('');setUntil(Date.now()+next.retryAfter*1000);
        input.current?.focus({preventScroll:true});
      }else{
        const token=await account.approveTelegramSave({id:challenge.id,code,editProfileId,telegramProof:binding.proof});
        if(!mounted.current)return;
        if(typeof token!=='string'||!/^[0-9a-f]{64}$/.test(token))throw Error('Не удалось подтвердить сохранение');
        exit(()=>done({token,proof:binding.proof}));
        return;
      }
    }catch(e){
      if(!mounted.current)return;
      setCode('');setError(e.message);
      if(e.retryAfter)setUntil(Date.now()+e.retryAfter*1000);
      if(e.status===410)setChallenge(null);
      else input.current?.focus({preventScroll:true});
    }
    active.current=false;setBusy(false);
  }
  return <BottomSheet label={label} close={close} centered={!compact.matches} busy={busy}>
    {(hide,exit)=><section className="action-sheet telegram-check" onKeyDown={e=>{
      if(e.key==='Enter'&&e.target.tagName==='INPUT'){
        e.preventDefault();e.stopPropagation();request(challenge?exit:null);
      }
    }}>
      <div className="illustration"><FluentEmoji symbol="📬"/></div>
      <h2>{label}</h2>
      {challenge?<Fragment>
        <p>Отправили код на <strong>{email}</strong></p>
        <CodeInput value={code} input={input} locked={busy} error={!!error}
          onChange={next=>{setCode(next);setError('');}}/>
        <ResendButton seconds={seconds} busy={busy} send={()=>request(null)}/>
      </Fragment>:<Fragment>
        <p>Подтверди почту профиля. Telegram сохранится при публикации встречи.</p>
        {account.ownerEmail?<p>{email}</p>:<FloatingField name="telegram-email" label="Почта профиля"
          type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} showLabel={false}
          maxLength={254} disabled={busy} value={entered} onChange={e=>{setEntered(e.target.value);setError('');}}/>}
      </Fragment>}
      <InlineAlert>{error}</InlineAlert>
      <Button fullWidth loading={busy} disabled={challenge?code.length!==6:!email||seconds>0}
        onClick={()=>request(challenge?exit:null)}>{challenge?'Подтвердить':'Получить код'}</Button>
      <Button family="neutral" fullWidth disabled={busy} onClick={hide}>Отмена</Button>
    </section>}
  </BottomSheet>;
}
