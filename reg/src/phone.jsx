import {createElement,Fragment,useLayoutEffect,useState} from '../vendor/ui.js';
import {Checkbox} from './verification.jsx';
import {FloatingField} from './ui.jsx';
import {contactForm,contactLabel} from './contact-fields.mjs';
import telegram from './icons/telegram-share.svg';
import whatsapp from './icons/whatsapp-share.svg';

const methods=[
  {kind:'whatsapp',title:'WhatsApp',label:'Номер WhatsApp',share:'shareWhatsapp',save:'saveWhatsapp',
    hint:'Укажи номер с кодом страны, например +7 9XX XXX-XX-XX.'},
  {kind:'telegram',title:'Telegram',label:'Имя пользователя в Telegram',share:'shareTelegram',save:'saveTelegram',
    hint:'Введи имя без ссылки. От 5 до 32 латинских букв, цифр или знаков «_», в начале буква.'}
];

export function MessengerIcon({kind}){
  return <span className="share-icons messenger-icon" aria-hidden="true">
    <span className={kind}><img src={kind==='telegram'?telegram:whatsapp} alt=""/></span>
  </span>;
}

function ContactField({method,value,invalid,change,disabled}){
  const [touched,touch]=useState(false);
  const {label,kind,hint}=method;
  const warn=touched&&invalid;
  return <>
    <FloatingField name={kind} label={label} type={kind==='whatsapp'?'tel':'text'}
      autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={64}
      value={value} disabled={disabled} aria-invalid={warn||undefined}
      aria-describedby={warn?'hint-'+kind:undefined} onBlur={()=>touch(true)}
      onChange={event=>change({[kind]:event.target.value,confirmed:false})}/>
    {warn&&<p className="contact-error" id={'hint-'+kind} role="alert">{hint}</p>}
  </>;
}

function ContactSwitch({method,value,on,change,disabled}){
  const {kind,title,share,save}=method;
  return <label className="contact-switch" data-box-control="">
    <MessengerIcon kind={kind}/>
    <span>{title}{value&&<small>{contactLabel(kind,value)}</small>}</span>
    <input type="checkbox" role="switch" checked={on} disabled={disabled}
      aria-label={'Показать '+title+' участникам'} onChange={event=>change({[share]:event.target.checked,[save]:false,confirmed:false})}/>
  </label>;
}

function ContactFields({draft,saved,change,form,meeting,disabled}){
  return <div className="contact-fields" role="group" aria-label={meeting?'Связь с участниками':'Контакты'}>
    <h4>{meeting?'Связь с участниками':'Контакты'} <small>Необязательно</small></h4>
    {methods.map(method=>{
      const {kind,share,save}=method;
      const stored=saved[kind],on=!!draft[share];
      return <Fragment key={kind}>
        {meeting&&<ContactSwitch method={method} value={stored} {...{on,change,disabled}}/>}
        {(!meeting||on&&!stored)&&<ContactField method={method} invalid={form.invalid[kind]}
          value={draft[kind]??contactLabel(kind,stored)} {...{change,disabled}}/>}
        {meeting&&on&&!stored&&<Checkbox name={save} checked={!!draft[save]} disabled={disabled}
          onChange={event=>change({[save]:event.target.checked})}>
          Сохранить {method.title} в профиле для следующих встреч
        </Checkbox>}
      </Fragment>;
    })}
    {form.consent&&<Checkbox name={meeting?'meeting-contacts':'profile-contacts'} checked={!!draft.confirmed}
      disabled={disabled} required onChange={event=>change({confirmed:event.target.checked})}>
      Это мои контакты. {meeting?'Разрешаю показать их участникам этой встречи до её завершения.':'Разрешаю сохранить их в профиле. Для каждой встречи сам выбираю, что показать участникам.'}{' '}
      <a href="/requisites.html#contacts" target="_blank" rel="noopener noreferrer">Условия</a>
    </Checkbox>}
  </div>;
}

// На новой встрече и при смене сеанса, владельца или ревизии оба переключателя выключены.
export function useContactFields(account,{meeting=false,visible=true,disabled=false,onChange}={}){
  const [state,setState]=useState(null);
  const saved=account.contacts||{};
  const owner=account.user?.id||account.pendingId;
  const scope=visible&&account.contactsEnabled&&owner?[owner,account.expires,saved.revision,account.previousDocuments].join(':'):'';
  const draft=scope&&state?.scope===scope?state:{};
  useLayoutEffect(()=>{setState(null);},[scope]);
  function change(patch){
    setState({...draft,...patch,scope});
    onChange?.();
  }
  const form=contactForm(scope?saved:{},draft,meeting);
  if(form.payload&&form.consent&&account.previousDocuments)form.payload.contactConsent='__V8_CONTACTS__';
  return {...form,reset:()=>setState(null),revoke:()=>setState(prev=>prev&&{...prev,confirmed:false}),fields:scope?
    <ContactFields key={scope} {...{draft,saved,change,form,meeting,disabled}}/>:null};
}
