import {storyPhoto} from '../src/artwork.mjs';
import {staticDemo} from '../src/api.mjs';
import {createElement, useEffect, useRef, useState, Button} from '../vendor/ui.js';
import {fromMessage} from '../src/experience.mjs';
import {storyURL, drawStory} from '../src/story.mjs';
import {themes, when} from '../src/meetings.mjs';
import {board, designOf, icon, Action, RoundButton, FloatingField} from './ui.jsx';
import {ToolSheet} from './sheets.jsx';

export function Story({item,close}) {
  const canvas=useRef();
  const [file,setFile]=useState(),[error,setError]=useState('');
  const url=storyURL(item,location.href),src=storyPhoto(item);
  useEffect(()=>{
    let alive=true;
    drawStory(canvas.current,item,src,url).then(blob=>{
      if(alive)setFile(new File([blob],'tusovki-'+item.date+'.png',{type:'image/png'}));
    }).catch(()=>{if(alive)setError('Не удалось создать сторис. Попробуйте открыть сайт в браузере.');});
    return ()=>{alive=false;};
  },[src,url]);
  const share=file && navigator.canShare?.({files:[file]});
  function save(){
    const link=document.createElement('a');
    link.href=URL.createObjectURL(file);link.download=file.name;
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),60000);
  }
  return <ToolSheet label="Добавить в сторис" close={close}>
    {()=> <div className="story-content">
      <canvas width="1080" height="1920" aria-label="Приглашение в формате 9 на 16" data-design={designOf(item)} ref={canvas}/>
      <small>{board?'QR-код ведёт на эту встречу.':staticDemo?'В QR-коде сохранены данные примера.':'Локальный QR работает только на этом компьютере.'} {src?'В PNG попадёт загруженное фото.':'В PNG будет символ вместо фото.'} Время и место видны получателю.</small>
      {error && <small role="alert">{error}</small>}
      <div className="story-tools">
        {share && <Action startIcon={icon('share')} onClick={async()=>{
          try{await navigator.share({files:[file]});}catch(e){if(e.name!=='AbortError')setError('Сохраните картинку и добавьте её в сторис вручную.');}
        }}>Поделиться</Action>}
        {share ? <RoundButton name="download" className="large" label="Скачать PNG" onClick={save}/> :
          <Action disabled={!file} startIcon={icon('download')} onClick={save}>{file?'Скачать PNG':'Готовим сторис…'}</Action>}
      </div>
    </div>}
  </ToolSheet>;
}
const exampleMessage='Завтра в 19:00 играем в волейбол возле Триумфа';
export function BotComposer({close,apply}){
  const [raw,write]=useState('');
  const draft=fromMessage(raw);
  return <ToolSheet label="Из Telegram" close={close}>
    {(hide,exit)=><div className="bot-body">
      <small>Бот не подключён. Текст разбирается на устройстве.</small>
      <FloatingField multiline name="message" label="Сообщение боту" value={raw} maxLength={500} onChange={e=>write(e.target.value)}/>
      {!raw.trim()?<Button family="neutral" size="s" onClick={()=>write(exampleMessage)}>Попробовать пример</Button>:
        <div className="bot-card">
          <strong>{draft.title || 'Дополните название'}</strong>
          <p>{[draft.date && when({date:draft.date,time:draft.time||'—'}),draft.place].filter(Boolean).join(' · ')||'Уточните место и время в форме'}</p>
          <small>{themes[draft.theme]}{draft.group?' · Есть ссылка на группу':''}</small>
        </div>}
      <Action disabled={!raw.trim()} onClick={()=>exit(()=>apply(draft))}>Перенести в форму</Action>
    </div>}
  </ToolSheet>;
}
