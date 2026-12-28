import {CreateButton} from './create-button.jsx';
import {useScrollEdges} from './scroll-edges.jsx';
import {Profile,ProfileMenu} from './profile.jsx';
import {Avatar,Author,Glyph} from './person.jsx';
import {usePhone,enabled as phoneEnabled} from './phone.jsx';
import {publicationDraft,restorePublication,rememberPublication,forgetPublication} from './publication.js';
import {loadProfile,meetingAuthor,publicationAuthor} from './identity.js';
import {samples,presentExamples} from './samples.js';
import {useMeetings} from './use-meetings.jsx';
import {api, staticDemo} from '../src/api.mjs';
import {createElement, Fragment, useEffect, useLayoutEffect, useRef, useState, createRoot, BoxUIProvider, Button} from '../vendor/ui.js';
import {communities, cityExamples, loadCommunity, inCommunity} from '../src/communities.mjs';
import {occurrence, ended, fromMessage, readInvitation} from '../src/experience.mjs';
import {visibleInFeed} from '../src/promotion.mjs';
import {examples, when} from '../src/meetings.mjs';
import {board, compact, Action, Loader} from './ui.jsx';
import {LikesContext, Meeting} from './cards.jsx';
import {CommunityList, Feed} from './feed.jsx';
import {MeetingMenu} from './meeting-menu.jsx';
import {Editor} from './editor.jsx';
import {Detail} from './detail.jsx';
import {ReviewQueue, Access} from './moderation.jsx';

const demoItems=examples;
const createdNotice='Создано';
function scrollFeedToTop(){
  const scroller=compact.matches?document.getElementById('page-scroll'):window;
  scroller.scrollTo(0,0);
}
function loadPrefs(){
  let data;
  try{data=JSON.parse(localStorage.getItem('svfu-signals'));}catch{}
  return {views:data?.views||{},likes:data?.likes||{}};
}
function incomingDraft(){
  if(board||!location.hash.startsWith('#draft='))return;
  try{return fromMessage(decodeURIComponent(location.hash.slice(7)).slice(0,500));}catch{}
}
function Board(){
  const [revision,reset]=useState(0);
  const [message,show]=useState('');
  function restart(clear){
    if(clear)history.replaceState({},'',location.pathname);
    reset(n=>n+1);
  }
  useLayoutEffect(()=>{api.onClear(()=>restart(true));},[]);
  async function logout(){
    if(!api.moderator&&!window.confirm('Завершить доступ во всех вкладках этого браузера? Восстановить управление встречами не получится.'))return;
    try{await api.logout();}
    catch{show('Вкладка очищена. Отзыв доступа на сервере не подтверждён.');}
  }
  return <><App key={revision} restart={restart} logout={logout}/>
    {message && <button id="toast" onClick={()=>show('')}>{message}</button>}</>;
}

function App({restart,logout}) {
  useScrollEdges();
  useEffect(()=>{
    const markKeyboard=event=>{
      if(event.key==='Tab'||(['Enter',' '].includes(event.key)&&event.target.closest?.('button')))
        document.documentElement.dataset.keyboard='';
    };
    const markPointer=()=>delete document.documentElement.dataset.keyboard;
    window.addEventListener('keydown',markKeyboard,true);
    window.addEventListener('pointerdown',markPointer,true);
    return ()=>{
      window.removeEventListener('keydown',markKeyboard,true);
      window.removeEventListener('pointerdown',markPointer,true);
    };
  },[]);
  useEffect(()=>{
    const telegram=window.Telegram?.WebApp;
    if(telegram?.isVersionAtLeast?.('7.10')) telegram.setBottomBarColor?.('#000000');
  },[]);
  const {created,loading,status,reload,accept,updateDetail,forget,revision}=useMeetings();
  const [fixtures]=useState(()=>import.meta.showSamples?samples(Date.now()):[]);
  const [prefs,setPrefs]=useState(()=>board?{likes:fixtures.length?{[occurrence(fixtures[3])]:true}:{},views:{}}:loadPrefs());
  const account=usePhone();
  const [profile,setProfile]=useState(loadProfile);
  // Локальный профиль нужен старым карточкам. Он не подтверждает вход.
  const localProfile=phoneEnabled?null:profile;
  useEffect(()=>{
    const sync=()=>setProfile(loadProfile());
    window.addEventListener('storage',sync);
    return ()=>window.removeEventListener('storage',sync);
  },[]);
  const [step,setStep]=useState('view');
  const [community,setCommunity]=useState(()=>board?communities[0]:loadCommunity());
  function selectCommunity(place){
    close();
    if(community.id===place.id){reload();return;}
    setCommunity(place);reset();
    if(board)return;
    try{localStorage.setItem('tusovki-community',place.id);}catch{}
  }
  const [saved,setSaved]=useState(()=>board&&!api.moderation?restorePublication():undefined);
  const [seed,setSeed]=useState(()=>location.hash==='#create'?saved:incomingDraft());
  // Ожидание публикации существует только до явной отмены или ухода со страницы.
  // Восстановление вкладки и обычный вход по плюсу никогда не отправляют черновик.
  const intent=useRef(null),sending=useRef(false);
  const [joining,setJoining]=useState(false);
  function stopJoining(){
    intent.current=null;
    setJoining(false);
    setStep('view');
  }
  function resume(){
    setSeed(saved);
    go('#create');
  }
  function change(key,id,value) {
    setPrefs(state=>{
      const next={...state[key]};
      if(value===null)delete next[id];else next[id]=value;
      return {...state,[key]:next};
    });
  }
  useEffect(()=>{
    if(board)return;
    try{localStorage.setItem('svfu-signals',JSON.stringify(prefs));}catch{}
  },[prefs]);
  function newDraft(title,image){
    setSeed({...fromMessage(title),image});
    go('#create');
  }
  const [hash,setHash] = useState(location.hash);
  const [mobile,setMobile] = useState(compact.matches);
  const [topic,setTopic] = useState('');
  const [toast,setToast] = useState('');
  const timer = useRef(), panel = useRef(), previous = useRef(), editorBack=useRef();
  const [reports,setReports]=useState(()=>{
    if(board)return {};
    try {const saved=JSON.parse(localStorage.getItem('svfu-reports'));return saved && typeof saved==='object'?saved:{};} catch {return {};}
  });
  const [now,tick]=useState(Date.now);
  useEffect(()=>{
    // Время задаётся с точностью до минуты. Попадаем на её границу
    // независимо от секунды открытия страницы и обновляемся при возврате.
    let timer;
    function update(){
      clearTimeout(timer);
      const time=Date.now();
      tick(time);
      if(!document.hidden)timer=setTimeout(update,10000-time%10000);
    }
    update();
    document.addEventListener('visibilitychange',update);
    return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',update);};
  },[]);
  const publicItems=presentExamples(created,!api.moderation,fixtures);
  const items = (board?publicItems:[...created,...demoItems,...cityExamples]).filter(item=>!Object.hasOwn(reports,item.id));
  function leavePanel() {
    setToast('');
    history.replaceState({},'',location.href.split('#')[0]);
    setHash('');
    scrollFeedToTop();
  }
  function remember(data) {
    setReports(data);
    if(board)return false;
    try {localStorage.setItem('svfu-reports',JSON.stringify(data));return true;} catch {return false;}
  }
  async function report(id,reason) {
    try {
      const item=items.find(i=>i.id===id);
      const receipt=item.sample?null:await api.report(item,reason);
      const persisted=remember({...reports,[id]:true});
      // history.back() асинхронен. Убираем адрес скрытой карточки из состояния
      // сразу, иначе предупреждение о пропавшей встрече заменяет номер жалобы.
      setHash('');
      close();
      notify((receipt?'Жалоба №'+receipt.id+' в очереди. ':'')+
        (persisted?'Встреча скрыта':'Встреча скрыта до перезагрузки'),5000);
    } catch(error){notify(error.message,5000);}
  }
  function restore(){
    const persisted=remember({});
    notify(persisted?'Скрытые встречи снова видны':'Встречи возвращены до перезагрузки');
  }
  const choosing = hash==='#communities';
  const personal=(hash==='#mine'||joining)&&!api.moderation;
  const mine=!staticDemo&&(hash==='#mine'||(board&&api.moderation&&hash==='#moderation'));
  // При выборе вуза из формы сохраняем в ней даже загруженное фото.
  const editorHash = choosing ? history.state?.editor : hash;
  const editing = editorHash==='#create'||editorHash?.startsWith('#draft=')&&!!seed;
  const selected = items.find(item=>hash==='#meeting-'+item.id)||(!board&&readInvitation(hash));
  // Чужую карточку открываем только после проверки по ID. Обновление ленты
  // не должно само снимать блокировку после ошибки или простоя.
  const detailId=selected?.mine===false&&created.includes(selected)?selected.id:null;
  const detailWatch=useRef(null);
  const [verified,verify]=useState(null);
  const [detailMessage,explain]=useState('');
  useLayoutEffect(()=>{
    if(!detailId)return;
    let mounted=true;
    const check=api.watchDetail(detailId,{
      onData(item){
        updateDetail(item);
        verify(detailId);
        explain('');
      },
      onClear(){if(mounted)verify(null);},
      onIdle(){explain('Карточка скрыта после трёх минут без действий.');},
      onError(error){
        if(![401,403,404].includes(error.status)){
          explain(error.message);
          return;
        }
        forget(detailId);
        leavePanel();
        notify('Встреча недоступна или удалена');
      }
    });
    detailWatch.current=check;
    return ()=>{
      mounted=false;
      check.stop();
      detailWatch.current=null;
      verify(null);
      explain('');
    };
  },[detailId]);
  const checking=detailId&&verified!==detailId;
  const active=checking?null:selected;
  const author=active&&meetingAuthor(active,profile);
  const upcoming=items.filter(item=>visibleInFeed(item,now) && !(checking&&item.id===detailId) &&
    (inCommunity(item,community.id)||(import.meta.showSamples&&item.scene&&item.sample&&community.id==='agatu')));
  useEffect(()=>{
    if(!active?.listed||active.sample)return;
    const key=active.theme;
    setPrefs(state=>({...state,views:{...state.views,[key]:Math.min(6,(state.views[key]||0)+1)}}));
  },[active?.id]);
  const open = !!active || !!checking || editing || choosing || mine || personal;
  const showCreated=toast===createdNotice&&!open;
  const login=board&&api.moderation&&!api.signedIn&&(mine||editing);
  const profileTitle=step==='code'?'Код из СМС':step==='phone'?'Знакомство':step==='account'?account.user?'Изменить профиль':'Знакомство':step==='edit'?profile?'Изменить профиль':'Знакомство':'Профиль';
  const panelTitle = personal?profileTitle:login?'Модерация':checking?'Встреча':mine?'Мои встречи':choosing?'Выберите ленту':editing?'Новая встреча':active?.title;
  function notify(message,ms=2600) {
    clearTimeout(timer.current);
    setToast(message);
    timer.current = setTimeout(()=>setToast(''),ms);
  }
  async function logoutProfile(){
    await account.change('logout');
    if(location.hash==='#mine')leavePanel();
  }
  function go(next) {
    if(joining)stopJoining();
    if(next==='#mine')setStep(account.user||localProfile?'view':!phoneEnabled?'edit':account.expires?'account':'phone');
    if (hash===next) { if(panel.current)panel.current.scrollTop=0;return; }
    if (!open) previous.current = document.activeElement;
    const editor=next==='#communities' && editing ? editorHash : undefined;
    // По прямой ссылке за панелью может не быть ленты в истории браузера.
    const hasFeedEntry=!open || !!history.state?.panel;
    history[open?'replaceState':'pushState']({panel:hasFeedEntry,editor},'',next);
    setHash(next);
  }
  function close() {
    if(joining&&sending.current){stopJoining();return;}
    if(personal&&step==='code'){setStep('phone');return;}
    if(joining){stopJoining();return;}
    if(personal&&step!=='view'&&(account.user||localProfile||step==='edit')){setStep('view');return;}
    if(choosing && editing){go(editorHash);return;}
    if(editing&&editorBack.current){editorBack.current();return;}
    if (history.state?.panel) history.back();
    else {
      history.replaceState({},'',location.href.split('#')[0]);
      setHash('');
    }
  }
  function reset() {
    setTopic('');
    scrollFeedToTop();
  }
  async function like(item) {
    const started=revision();
    try {accept(await api.interest(item,!item.liked),started);}
    catch(error){notify(error.message);reload();}
  }
  async function publish(fields) {
    const data={...fields,community:seed?.community||community.id};
    if(!board)return saveMeeting(data);
    if(account.checking)throw Error('Проверяем вход. Повторите через несколько секунд.');
    const draft=publicationDraft(data,seed?.draftId);
    setSaved(draft);
    setSeed(draft);
    const stored=rememberPublication(draft);
    if(!phoneEnabled){
      leavePanel();
      notify(stored?'Черновик сохранён':'Черновик сохранён до обновления страницы',4000);
      return;
    }
    if(!stored)notify('Черновик сохранён до обновления страницы.',5000);
    if(account.user)return sendDraft(draft,account.user);
    intent.current=draft;
    setJoining(true);
    setStep(account.expires?'account':'phone');
  }
  async function finishProfile(user,warning){
    const draft=intent.current;
    if(!draft){
      leavePanel();
      setStep('view');
      notify(warning||createdNotice,1800);
      return;
    }
    if(location.hash!=='#create'||sending.current)return;
    if(warning)notify(warning,4000);
    try{await sendDraft(draft,user,true);}
    catch(error){
      if(intent.current!==draft)return;
      setSeed({...draft,error:error.message});
      stopJoining();
    }
  }
  async function sendDraft(draft,user,afterLogin=false){
    if(sending.current)return;
    sending.current=true;
    try{
      const {draftId,...data}=draft;
      const ticket=await account.permit(user,draftId);
      if(location.hash!=='#create'||(afterLogin&&intent.current!==draft))return;
      await saveMeeting({...data,author:publicationAuthor(user)},ticket);
      forgetPublication();
      setSaved(undefined);
      stopJoining();
    }finally{sending.current=false;}
  }
  async function saveMeeting(data,ticket){
    const started=revision();
    const item=await api.save(data,ticket);
    accept(item,started);
    if(item.listed){
      if(ticket)setCommunity(communities.find(c=>c.id===item.community)||communities[0]);
      reset();
    }
    tick(Date.now());
    if(location.hash==='#create'||location.hash.startsWith('#draft=')){
      leavePanel();
      setSeed(undefined);
      notify(createdNotice,1600);
      return;
    }
    notify('Встреча опубликована');
  }
  useEffect(()=>{
    const resize = ()=>setMobile(compact.matches);
    const navigate = ()=>{
      stopJoining();
      if(location.hash.startsWith('#draft='))setSeed(incomingDraft());
      else if(location.hash==='#create')setSeed(board?restorePublication():undefined);
      setHash(location.hash);
    };
    compact.addEventListener('change',resize);
    window.addEventListener('popstate',navigate);
    window.addEventListener('hashchange',navigate);
    return ()=>{
      compact.removeEventListener('change',resize);
      window.removeEventListener('popstate',navigate);
      window.removeEventListener('hashchange',navigate);
    };
  },[]);
  useEffect(()=>{
    if (!open) return;
    const escape = e=>{if(e.key==='Escape' && !document.querySelector('.sheet-layer')) close();};
    window.addEventListener('keydown',escape);
    return ()=>window.removeEventListener('keydown',escape);
  },[open,mobile,hash,step,joining]);
  useLayoutEffect(()=>{
    if (open) {
      panel.current.scrollTop=0;
      if(step!=='code'&&!(editing&&panel.current.contains(document.activeElement)))panel.current.focus({preventScroll:true});
    } else {
      previous.current?.focus({preventScroll:true});
      previous.current=null;
      if (hash && hash!=='#map' && !loading && !status) notify('Встреча недоступна или удалена');
    }
  },[hash,mobile,open,step]);
  function content(dismiss,exit=after=>after()){
    return <aside id="side" data-screen={personal?'profile':active?'detail':choosing?'communities':editing?'editor':'other'} ref={panel} tabIndex={-1} aria-label={panelTitle} role={mobile?undefined:"region"}>
      <div className="panel-controls">
        {personal&&step==='view'&&<ProfileMenu onLogout={account.expires?logoutProfile:undefined} notify={notify}/>}
        {active&&<div className="person-title"><Avatar person={author}/><Author person={author}/></div>}
        {active ? active.listed && <MeetingMenu notify={notify} key={active.id} item={active} report={report} mobile={mobile}/>
          : <h2>{panelTitle}</h2>}
        <button type="button" id="close" aria-label={personal&&step==='code'?'Вернуться к номеру телефона':'Закрыть'} onClick={dismiss}><Glyph name="alt-arrow-left" size={24}/></button>
      </div>
      {login && <Access restart={restart}/>}
      {personal&&<Profile finishProfile={finishProfile} publishing={joining} resume={saved?resume:undefined} account={account} profile={localProfile} update={setProfile} created={created.filter(item=>item.mine)}
        {...{step,setStep,go,newDraft,notify,now,status}}/>}
      {mine && !personal && !login && <section className="mine">
        {board&&api.moderator&&<small>Вход модератора действует до 15 минут.</small>}
        {board&&api.signedIn&&<Button family="neutral" size="s" onClick={logout}>Выйти</Button>}
        {board && <a href={new URL('../credits.html',import.meta.url).href}>Лицензии</a>}
        {board && api.moderator && <ReviewQueue reload={reload}/>}
        {status && <p role="alert">{status}</p>}
        {created.filter(i=>i.mine).map(item=><div key={item.id}>
          <small>{ended(item,now)&&'Завершена · '}{when(item,true)}</small>
          <Meeting item={item} go={go}/>
        </div>)}
      </section>}
      {choosing && <CommunityList current={community} select={place=>exit(()=>selectCommunity(place))}/>}
      {editing && !joining && !login && <Editor backRef={editorBack} key={editorHash} hidden={choosing} publish={publish} seed={seed}/>}
      {checking && (detailMessage ? <section className="mine">
        <p role="status">{detailMessage}</p>
        <Action type="button" onClick={()=>{explain('');detailWatch.current?.refresh();}}>Обновить встречу</Action>
      </section> : <Loader/>)}
      {active && <Detail reload={reload} key={active.id+':'+active.version} change={change} item={active} notify={notify} like={like} now={now}/>}
    </aside>;
  }
  // Готовую ленту и открытые формы не перекрываем при обновлении в фоне.
  if(loading&&!open&&(!upcoming.length||hash.startsWith('#meeting-')))return <Loader/>;
  return <BoxUIProvider target="root" device="xs" radius="high" theme="light" iconStyle="bold">
    <LikesContext.Provider value={prefs.likes}>
    <div className={open?'layout split':'layout'}>
      <Feed account={account.user} profile={profile} status={status} reload={reload} now={now} preferences={prefs} community={community} choosing={choosing} toggleCommunity={()=>choosing?close():go('#communities')} items={upcoming} active={active} go={go} inert={open&&mobile} hiddenCount={Object.keys(reports).length} {...{topic,setTopic,reset,restore}}/>
      <div className="feed-fade" aria-hidden="true"/>
      {!(open&&(mobile||personal||editing))&&<nav id="dock" aria-label="Основная навигация">
        {showCreated
          ? <div className="created-notice" role="status"><Glyph name="check" size={24}/>{toast}</div>
          : <CreateButton newDraft={newDraft} resume={saved?resume:undefined}/>}
      </nav>}
      {open && content(close)}
    </div>
    {toast && !showCreated && <div id="toast" role="status">{toast}</div>}
    </LikesContext.Provider>
  </BoxUIProvider>;
}
createRoot(document.getElementById('root')).render(board?<Board/>:<App/>);
