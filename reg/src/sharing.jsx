import {FluentEmoji} from './fluent-emoji.jsx';
import {createElement,Fragment,useEffect,useRef,useState} from '../vendor/ui.js';
import {meetingPNG,savePNG} from './meeting-png.js';
import {Button,IconButton,InlineAlert} from './product.jsx';
import {Glyph} from './person.jsx';
import {compact} from './ui.jsx';
import {BottomSheet} from './sheets.jsx';
import instagram from './icons/instagram-share.svg';
import telegram from './icons/telegram-share.svg';
import whatsapp from './icons/whatsapp-share.svg';

export function ShareIcons(){
  return <span className="share-icons" aria-hidden="true">
    <span><img src={instagram} alt=""/></span>
    <span><img src={telegram} alt=""/></span>
    <span className="whatsapp"><img src={whatsapp} alt=""/></span>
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
  const label=failed?'Картинка не готова':manual?'Добавь сторис вручную':'Добавить в сторис';
  const arrow=<Glyph name="arrow-right" size={24}/>;
  return <BottomSheet label={label} close={close} centered={!compact.matches}>
    {hide=><section className="action-sheet story-sheet">
      <div className="illustration" aria-hidden="true"><FluentEmoji symbol={failed?'🖼️':manual?'📲':'💌'}/></div>
      <h2 aria-live="polite">{label}</h2>
      {failed?<Fragment>
        <p>Не удалось создать приглашение. Открой встречу ещё раз.</p>
        <Button fullWidth endIcon={arrow} onClick={hide}>Открыть встречу</Button>
      </Fragment>:<Fragment>
        {manual&&<p>Скачай картинку и добавь её в сторис.</p>}
        <div className="story-preview" aria-busy={!file}>
          <canvas ref={canvas} width="1080" height="1920" role="img" aria-label={'Приглашение · '+item.title}/>
          {!file&&<span className="spinner" role="status" aria-label="Готовим приглашение"/>}
        </div>
        {error&&<InlineAlert>{error}</InlineAlert>}
        <div className="story-tools">
          {manual?<Button fullWidth disabled={!file} onClick={download}>Скачать PNG</Button>:<Fragment>
            <Button fullWidth disabled={!file} loading={busy} endIcon={arrow} onClick={share}>Поделиться</Button>
            <IconButton size="l" disabled={!file||busy} aria-label="Скачать PNG"
              icon={<Glyph name="download" size={24}/>} onClick={download}/>
          </Fragment>}
        </div>
      </Fragment>}
    </section>}
  </BottomSheet>;
}
