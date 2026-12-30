import {createElement,Fragment,useLayoutEffect,useRef,useState} from '../vendor/ui.js';
import {approvalError,nextRequestAt} from './telegram-ui.mjs';
import {maskEmail,normalizeEmail} from './email-address.js';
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
  const [incorrect,setIncorrect]=useState(false);
  const label=incorrect?'Код не подошёл':challenge?'Код из письма':'Сохранить Telegram?';
  const hint=incorrect?'Проверь код в последнем письме.':!challenge?
    'Подтверди почту. Telegram сохранится при публикации встречи.':
    code.length===6?'Код отправлен на почту':'Отправили код на почту';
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
    if(exit?code.length!==6||!challenge:!email||Date.now()<until)return;
    active.current=true;setBusy(true);setError('');setIncorrect(false);
    try{
      if(!exit){
        const next=await account.start({email,editProfileId});
        if(!mounted.current)return;
        setChallenge(next);setCode('');setUntil(nextRequestAt(next.retryAfter));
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
      const state=approvalError(e);
      setCode('');
      if(state==='incorrect'&&challenge)setIncorrect(true);else setError(e.message);
      if(e.retryAfter)setUntil(Math.max(until,nextRequestAt(e.retryAfter)));
      if(state==='expired')setChallenge(null);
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
      <div className="illustration"><FluentEmoji symbol={incorrect?'⚠️':challenge?'📨':'📬'}/></div>
      <div className="sheet-copy" aria-live="polite">
        <h2>{label}</h2>
        <p>{hint}</p>
      </div>
      <div className="telegram-email">
        {account.ownerEmail||challenge?<strong>{maskEmail(email)}</strong>:
          <FloatingField name="telegram-email" label="Почта профиля"
            type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} showLabel={false}
            maxLength={254} disabled={busy} value={entered} onChange={e=>{setEntered(e.target.value);setError('');}}/>}
        {challenge&&<Fragment>
          <CodeInput value={code} input={input} locked={busy} error={incorrect||!!error} label="Код из письма"
            onChange={next=>{setCode(next);setError('');setIncorrect(false);}}/>
          <ResendButton compact seconds={seconds} busy={busy} send={()=>request(null)}/>
        </Fragment>}
        <InlineAlert>{error}</InlineAlert>
      </div>
      <div className="sheet-actions">
        <Button fullWidth loading={busy} disabled={challenge?code.length!==6:!email||seconds>0}
          onClick={()=>request(challenge?exit:null)}>{challenge?'Подтвердить':'Получить код'}</Button>
        <Button family="neutral" fullWidth disabled={busy} onClick={hide}>Отмена</Button>
      </div>
    </section>}
  </BottomSheet>;
}
