import {FluentEmoji} from './fluent-emoji.jsx';
import {createElement} from '../vendor/ui.js';
import {BottomSheet} from './sheets.jsx';
import {compact} from './ui.jsx';
import {Button} from './product.jsx';

export async function copyEventText(value,notify){
  if(!await copyPlainText(value))return false;
  notify('Ссылка скопирована',3000,'🔗');
  return true;
}

export async function copyPlainText(value){
  try{
    await navigator.clipboard.writeText(value);
  }catch{
    const field=document.createElement('textarea');
    const last=document.activeElement;
    field.value=value;
    field.readOnly=true;
    field.className='event-copy-proxy';
    document.body.append(field);
    try{
      field.select();
      field.setSelectionRange(0,value.length);
      if(!document.execCommand('copy'))return false;
    }catch{return false;}
    finally{
      field.remove();
      last?.focus({preventScroll:true});
    }
  }
  return true;
}

export function ManualCopy({value,close}){
  const title='Скопируй ссылку';
  return <BottomSheet label={title} close={close} centered={!compact.matches}>
    {hide=><section className="action-sheet event-manual">
      <div className="illustration" aria-hidden="true"><FluentEmoji symbol="🔗"/></div>
      <h2>{title}</h2>
      <textarea readOnly value={value} aria-label="Ссылка на встречу"
        onFocus={e=>e.target.select()} onClick={e=>e.target.select()}/>
      <Button family="neutral" fullWidth onClick={hide}>Закрыть</Button>
    </section>}
  </BottomSheet>;
}
