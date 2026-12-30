import {createElement,Fragment,useEffect,useRef,useState} from '../vendor/ui.js';
import {meetingPNG,savePNG} from './meeting-png.js';
import {Button,InlineAlert} from './product.jsx';
import {Glyph} from './person.jsx';
import {compact} from './ui.jsx';
import {BottomSheet} from './sheets.jsx';
import instagram from './icons/instagram-share.svg';
import telegram from './icons/telegram-share.svg';

export function ShareIcons(){
  return <span className="share-icons" aria-hidden="true">
    <span><img src={instagram} alt=""/></span>
    <span><img src={telegram} alt=""/></span>
  </span>;
}

function initialStory(){
  return {manual:!navigator.share||!navigator.canShare};
}

function canShare(file){
  try{return !!navigator.share&&!!navigator.canShare?.({files:[file]});}
  catch{return false;}
}

export function Story({item,close}){
  const canvas=useRef();
  const [state,setState]=useState(initialStory),[busy,setBusy]=useState(false);
  const {file,failed,manual,error}=state;
  useEffect(()=>{
    const task=new AbortController();
    setState(initialStory());
    meetingPNG(item,canvas.current,task.signal).then(file=>{
      if(!task.signal.aborted)setState({file,manual:!canShare(file)});
    }).catch(()=>{if(!task.signal.aborted)setState({failed:true});});
    return ()=>task.abort();
  },[item.id,item.listed,item.version]);
  async function share(){
    if(!file||busy)return;
    setBusy(true);
    try{await navigator.share({files:[file]});}
    catch(e){if(e.name!=='AbortError')setState({file,manual:true});}
    finally{setBusy(false);}
  }
  function download(){
    try{savePNG(file);setState({file,manual});}
    catch{setState({file,manual:true,error:'Не удалось скачать картинку'});}
  }
  const label=failed?'Картинка не готова':manual?'Сторис вручную':'Добавить в сторис';
  const arrow=<Glyph name="arrow-right" size={24}/>;
  return <BottomSheet label={label} close={close} centered={!compact.matches}>
    {hide=><section className="action-sheet story-sheet">
      <div className="sheet-copy">
        <h2 aria-live="polite">{label}</h2>
        {failed?<p>Не удалось создать приглашение. Открой встречу ещё раз.</p>:
          manual&&<p>Скачай картинку и добавь её в сторис.</p>}
      </div>
      {failed?<Button fullWidth endIcon={arrow} onClick={hide}>Открыть встречу</Button>:<Fragment>
        <div className="story-preview" aria-busy={!file}>
          <canvas ref={canvas} width="1080" height="1920" role="img" aria-label={'Приглашение · '+item.title}/>
          {!file&&<span className="spinner" role="status" aria-label="Готовим приглашение"/>}
        </div>
        {error&&<InlineAlert>{error}</InlineAlert>}
        <div className="sheet-actions">
          {!manual&&<Button fullWidth disabled={!file} loading={busy} onClick={share}>Поделиться</Button>}
          <Button fullWidth family={manual?'static':'neutral'} disabled={!file||busy} onClick={download}
            startIcon={<Glyph name="download" size={24}/>}>{manual?'Скачать PNG':'Скачать'}</Button>
        </div>
      </Fragment>}
    </section>}
  </BottomSheet>;
}
