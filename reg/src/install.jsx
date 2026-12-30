import {FluentEmoji} from './fluent-emoji.jsx';
import {createElement,Fragment,useEffect,useState} from '../vendor/ui.js';
import {Button,InlineAlert} from './product.jsx';
import {BottomSheet} from './sheets.jsx';
import {compact} from './ui.jsx';
import {copyEventText} from './event-copy.jsx';

const ua=navigator.userAgent;
const ios=/iPhone|iPod|iPad/i.test(ua)||(/Macintosh/.test(ua)&&navigator.maxTouchPoints>1);
const phone=/iPhone|iPod|Android.+Mobile/i.test(ua)||navigator.userAgentData?.mobile===true;
const webview=!!window.Telegram?.WebApp||/Telegram|Instagram|FBAN|FBAV|VKAndroidApp|VKiOSApp|; wv\)/i.test(ua)||
  (ios&&/AppleWebKit/.test(ua)&&!/Safari|CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua));
const display=matchMedia('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: fullscreen)');
const events=new EventTarget();
const storageKey='tusovka.install.yakutsk-day';
const installedKey='tusovka.install.complete';
const today=()=>Math.floor((Date.now()+9*3600000)/86400000);
let installed=false,deferred=null,shown,worker;
try{installed=localStorage.getItem(installedKey)==='yes';}catch{}
const standalone=()=>installed||display.matches||navigator.standalone===true;
const update=()=>events.dispatchEvent(new Event('change'));
display.addEventListener('change',update);
window.addEventListener('appinstalled',()=>{
  installed=true;deferred=null;
  try{localStorage.setItem(installedKey,'yes');}catch{}
  update();
});
window.addEventListener('storage',event=>{
  if(event.key!==installedKey)return;
  installed=event.newValue==='yes';
  if(installed)deferred=null;
  update();
});
// Событие может прийти до загрузки профиля или во время заполнения черновика.
window.addEventListener('beforeinstallprompt',event=>{
  if(!phone||webview||ios||display.matches)return;
  event.preventDefault();
  // Новое предложение браузера после удаления приложения снова разрешает установку.
  if(installed)try{localStorage.removeItem(installedKey);}catch{}
  installed=false;
  deferred=event;
  update();
});

async function register(){
  if(!window.isSecureContext||!('serviceWorker' in navigator)||window.top!==window)return null;
  let timer;
  try{
    const active=async ()=>{
      const registered=await navigator.serviceWorker.register('/app-sw.js',{scope:'/',updateViaCache:'none'});
      return registered.active?registered:await navigator.serviceWorker.ready;
    };
    return await Promise.race([active(),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),12000);})]);
  }catch{return null;}
  finally{clearTimeout(timer);}
}

// Без запроса разрешений. Регистрация нужна и до нажатия на кнопку подключения push.
export function registerAppWorker(){
  worker??=register().then(result=>{if(!result)worker=null;return result;});
  return worker;
}

function useInstall(){
  const [,render]=useState(0);
  useEffect(()=>{
    const refresh=()=>render(v=>v+1);
    events.addEventListener('change',refresh);
    refresh();
    return ()=>events.removeEventListener('change',refresh);
  },[]);
  return standalone();
}

function seenToday(){
  const day=String(today());
  if(shown===day)return true;
  try{
    if(localStorage.getItem(storageKey)!==day)return false;
    shown=day;
    return true;
  }
  catch{return true;} // При недоступном хранилище остаётся ручная установка.
}
function remember(){
  shown=String(today());
  try{localStorage.setItem(storageKey,shown);}catch{}
}
function occupied(){
  return document.hidden||navigator.onLine===false||location.hash||window.top!==window||
    document.activeElement?.matches('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]')||
    document.querySelector('.sheet-layer,dialog[open],[role="dialog"],[role="menu"],.layout.split,.notification,.screen-loader');
}

export function InstallPrompt({enabled}){
  const hidden=useInstall();
  const [open,show]=useState(false);
  useEffect(()=>{if(enabled)registerAppWorker();},[enabled]);
  useEffect(()=>{
    if(!enabled||hidden||!phone){show(false);return;}
    if(open)return;
    // Не перехватываем первое нажатие, фокус поля, прокрутку или чужую шторку.
    let timer;
    function wait(){
      clearTimeout(timer);
      // Проверяем дату и при возврате в оставленную со вчера вкладку.
      if(!document.hidden&&!seenToday())timer=setTimeout(offer,3500);
    }
    function offer(){
      if(standalone()||seenToday())return;
      if(occupied())return wait();
      remember();
      show(true);
    }
    const activity=['visibilitychange','pointerdown','keydown','focusin','input','scroll'];
    activity.forEach(name=>document.addEventListener(name,wait,true));
    wait();
    return ()=>{
      clearTimeout(timer);
      activity.forEach(name=>document.removeEventListener(name,wait,true));
    };
  },[enabled,hidden,open]);
  return open&&enabled&&!hidden?<InstallSheet close={()=>show(false)}/>:null;
}

export function InstallButton({children='Как установить',...props}){
  const hidden=useInstall();
  const [open,show]=useState(false);
  useEffect(()=>{if(hidden)show(false);},[hidden]);
  if(hidden)return null;
  return <Fragment>
    <Button family="neutral" {...props} aria-haspopup="dialog" onClick={()=>{remember();show(true);}}>{children}</Button>
    {open&&<InstallSheet close={()=>show(false)}/>}
  </Fragment>;
}

const title='Тусовка на телефоне';
const safari=['Открой сайт в Safari','Нажми «Поделиться»','Выбери «На экран Домой» и нажми «Добавить»'];
const android=['Открой сайт в Chrome','Нажми «⋮» в меню браузера','Выбери «Добавить на главный экран» и подтверди установку'];
const external=['Нажми «…» в меню приложения','Выбери «Открыть в браузере» или скопируй ссылку и открой её в браузере телефона'];

function InstallSheet({close}){
  const [busy,lock]=useState(false);
  const [error,report]=useState('');
  const [copy,setCopy]=useState('');
  const home=new URL('/',location.origin).href;
  const browser=ios?'Safari':'Chrome';
  const canInstall=!!deferred&&!webview&&!ios;
  const steps=webview?external:ios?safari:phone?android:['Открой ссылку на телефоне в Safari или Chrome'];
  async function install(exit){
    const event=deferred;
    if(!event||busy)return;
    deferred=null;
    lock(true);
    try{
      // Прямой вызов в обработчике нажатия. Один объект годится ровно для одной попытки.
      await event.prompt();
      const choice=await event.userChoice;
      if(choice.outcome==='accepted')installed=true;
      exit(close);
    }catch{
      lock(false);
      report('Открой меню браузера и установи Тусовку вручную.');
    }finally{update();}
  }
  async function copyLink(){
    const ok=await copyEventText(home,()=>{});
    setCopy(ok?'copied':'select');
  }
  return <BottomSheet label={title} close={close} centered={!compact.matches} busy={busy}>
    {(hide,exit)=><section className="action-sheet install-sheet">
      <div className="illustration install-icon" aria-hidden="true"><FluentEmoji symbol="📲"/></div>
      <div className="sheet-copy">
        <h2>{title}</h2>
        <p>Открывай встречи с экрана «Домой» и следи за обновлениями в приложении.</p>
      </div>
      {!canInstall&&!busy&&<ol>{steps.map((step,i)=><li key={step}>
        <span aria-hidden="true">{i+1}</span><div>{step}</div>
      </li>)}</ol>}
      <InlineAlert>{error}</InlineAlert>
      <div className="sheet-actions">
        {canInstall||busy?<Fragment>
          <Button fullWidth loading={busy} onClick={()=>install(exit)}>Установить</Button>
          <Button fullWidth family="neutral" disabled={busy} onClick={hide}>Позже</Button>
        </Fragment>:<Fragment>
          {(webview||!phone||ios&&/CriOS|FxiOS|EdgiOS/.test(ua))&&<Fragment>
            {copy==='select'?<label className="install-link">Скопируй ссылку и открой в {browser}
              <input readOnly value={home} onFocus={e=>e.target.select()} onClick={e=>e.target.select()}/>
            </label>:<Button fullWidth family="neutral" onClick={copyLink}>
              <span aria-live="polite">{copy==='copied'?'Ссылка скопирована':'Скопировать ссылку'}</span>
            </Button>}
          </Fragment>}
          <Button fullWidth onClick={hide}>Понятно</Button>
        </Fragment>}
      </div>
    </section>}
  </BottomSheet>;
}
