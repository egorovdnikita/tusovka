import {storyPhoto} from '../src/artwork.mjs';
import {staticDemo} from '../src/api.mjs';
import {createElement, useEffect, useRef, useState} from '../vendor/ui.js';
import {meetingPNG,savePNG} from './meeting-png.js';
import {board, designOf, icon, Action, RoundButton} from './ui.jsx';
import {ToolSheet} from './sheets.jsx';

export function Story({item,close}) {
  const canvas=useRef();
  const [file,setFile]=useState(),[error,setError]=useState('');
  const hasPhoto=board?item.photo&&!item.sample:storyPhoto(item);
  useEffect(()=>{
    const task=new AbortController();
    setFile(undefined);setError('');
    meetingPNG(item,canvas.current,task.signal).then(png=>{
      if(!task.signal.aborted)setFile(png);
    }).catch(()=>{if(!task.signal.aborted)setError('Не удалось создать картинку. Откройте встречу ещё раз.');});
    return ()=>task.abort();
  },[item.id,item.version,item.listed]);
  const share=file && navigator.canShare?.({files:[file]});
  const save=()=>savePNG(file);
  return <ToolSheet label="Добавить в сторис" close={close}>
    {()=> <div className="story-content">
      <canvas width="1080" height="1920" aria-label="Приглашение в формате 9 на 16" data-design={designOf(item)} ref={canvas}/>
      <small>{item.sample?'Пример встречи.':board?'QR-код ведёт на эту встречу.':staticDemo?'В QR-коде сохранены данные примера.':'Локальный QR работает только на этом компьютере.'} {hasPhoto?'В PNG попадёт загруженное фото.':'Приглашение будет без фото.'} Время и место видны получателю.</small>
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
