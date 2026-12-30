import {createElement,useLayoutEffect,useState} from '../vendor/ui.js';
import {codeDigits,remainingTime} from './email-address.js';
import {Glyph} from './person.jsx';
import {Button} from './product.jsx';

export function Checkbox({children,...props}){
  return <div className="round-check">
    <input {...props} type="checkbox" id={'consent-'+props.name}/>
    <span aria-hidden="true"><Glyph name="check" size={16}/></span>
    <label htmlFor={'consent-'+props.name}>{children}</label>
  </div>;
}

function CodeDigit({value,active}){
  return <span className="code-digit" data-focus={active} aria-hidden="true">{value}</span>;
}

// Один нативный input сохраняет автозаполнение, выделение и системную клавиатуру.
export function CodeInput({value,onChange,input,locked,error,label='Код из почты'}){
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
    <input aria-label={label} aria-invalid={!!error} ref={input}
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

export function ResendButton({seconds,busy,send,compact=false}){
  const timer=remainingTime(seconds);
  const wait=compact?'Новый код через '+timer.replace(/^0/,''):'Запросить новый через '+timer;
  return <Button type="button" size="xs" family="neutral" className="resend-button"
    disabled={busy||seconds>0} onClick={send}>
    {seconds?wait:compact?'Получить новый код':'Запросить новый код'}
  </Button>;
}
