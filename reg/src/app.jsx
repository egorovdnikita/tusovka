import {InstallPrompt} from './install.jsx';
import {desktopSection} from './layout.mjs';
import {cycleFocus} from './sheets.jsx';
import {usePageMotion} from './motion.jsx';
import {useViewport} from './viewport.jsx';
import {CreateButton} from './create-button.jsx';
import {useScrollEdges} from './scroll-edges.jsx';
import {StopDialog} from './personal-data.jsx';
import {Profile,ProfileForm,ProfileMenu,AdultAccess} from './profile.jsx';
import {Glyph} from './person.jsx';
import {useEmail,enabled as emailEnabled} from './email.jsx';
import {profileStep} from './email-address.js';
import {missingMeeting,publicationDraft,restorePublication,rememberPublication,forgetPublication} from './publication.js';
import {meetingAuthor,publicationAuthor} from './identity.js';
import {PublicProfile} from './participants.jsx';
import {Notification,ActionBar,EmptyState,Button} from './product.jsx';
import {useMeetings} from './use-meetings.jsx';
import {api} from '../src/api.mjs';
import {createElement, useEffect, useLayoutEffect, useRef, useState, createRoot, Fragment} from '../vendor/ui.js';
import {feeds, inCommunity, loadCommunity, schoolById, publicationFeed} from '../src/communities.mjs';
import {visibleInFeed} from '../src/promotion.mjs';
import {compact, Loader} from './ui.jsx';
import {LikesContext} from './cards.jsx';
import {CommunityList, DesktopNav, Feed} from './feed.jsx';
import {MeetingMenu,ReportReceipt} from './meeting-menu.jsx';
import {Editor} from './editor.jsx';
import {Detail,OrganizerBadge} from './detail.jsx';
import {Admin} from './moderation.jsx';

function scrollFeedToTop(){
  document.getElementById('page-scroll').scrollTo(0,0);
}
function PageShell({open,children}){
  return <div className={open?'layout split':'layout'}>{children}</div>;
}
function PageHeader({title,backLabel,back,children,canClose,rootPage}){
  return <div className="panel-controls">
    {!rootPage&&<button type="button" id="close" aria-label={canClose?'Закрыть':backLabel} onClick={back}><Glyph name={canClose?'close':'alt-arrow-left'} size={24}/></button>}
    {title&&(rootPage?<h1>{title}</h1>:<h2>{title}</h2>)}{children}
  </div>;
}

function App(){
  const account=useEmail();
  const intent=useRef(null);
  // Обновление условий временно заменяет весь интерфейс. Не теряем переданный при входе черновик.
  useLayoutEffect(()=>{
    if(!account.user?.ageStatus)return;
    if(account.signedInHere&&intent.current&&location.hash==='#create'&&history.state?.login){
      if(rememberPublication(intent.current,account.user.id))forgetPublication(null);
    }
    intent.current=null;
    if(history.state?.login)history.back();
  },[account.user?.ageStatus,account.user?.id]);
  // До ответа о сессии не показываем сохранённые данные прошлого профиля.
  if(account.checking)return location.hash==='#mine'
    ?<Fragment><Loader/><Notification message="Проверяем вход…" emoji="⏳" duration={0}/></Fragment>
    :<Loader/>;
  if(account.user?.ageStatus)return <AdultAccess key={account.user.id} account={account}/>;
  return <MeetingApp account={account} intent={intent}/>;
}

function MeetingApp({account,intent}) {
  useViewport();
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
  const {created,loading,status,reload,resetViewer,accept,updateDetail,forget,revision}=useMeetings();
  const [prefs,setPrefs]=useState({likes:{},views:{}});
  const viewer=useRef(),departures=useRef(new Set());
  const [requestedStep,setStep]=useState('view');
  const step=profileStep(requestedStep,account,emailEnabled);
  const [community,setCommunity]=useState(loadCommunity);
  useEffect(()=>{document.title='Тусовка · '+community.name;},[community]);
  function selectCommunity(place){
    close();
    activateFeed(place);
  }
  function activateFeed(place){
    try{localStorage.setItem('tusovki-community',place.id);}catch{}
    if(community.id===place.id){reload();return;}
    setCommunity(place);reset();
  }
  const [saved,setSaved]=useState();
  const [seed,setSeed]=useState();
  const [draftReady,setDraftReady]=useState(false);
  const owner=account.user?.id||null;
  // Ожидание публикации существует только до явной отмены или ухода со страницы.
  // Восстановление вкладки и обычный вход по плюсу никогда не отправляют черновик.
  const sending=useRef(false);
  const [joining,setJoining]=useState(false);
  function stopJoining(){
    intent.current=null;
    setJoining(false);
    setStep('view');
  }
  // До ответа сервера не открываем форму из истории и не читаем чужой черновик.
  useLayoutEffect(()=>{
    if(account.checking)return;
    const previous=viewer.current;
    if(previous===owner)return;
    viewer.current=owner;
    setDraftReady(true);
    if(previous!==undefined){
      // В том же кадре может завершиться регистрация. Очистить сообщения
      // прежнего сеанса, сохранив результат для нового владельца.
      setToast(current=>current?.audience===owner?current:null);
      departures.current.clear();
      resetViewer();
      setReports({});
      setReceipt(null);
      if(previous===null&&owner&&account.signedInHere&&intent.current){
        if(rememberPublication(intent.current,owner))forgetPublication(null);
        // Передаём черновик профилю до очистки намерения, даже если React
        // объединил ответ регистрации и возврат к форме в один рендер.
        if(schoolById(account.user.school)){
          setSeed(intent.current);
          stopJoining();
        }
        return;
      }
      if(!account.error)forgetPublication(previous);
      stopJoining();
      if(location.hash==='#create'||history.state?.editor==='#create')leavePanel();
    }
    const restored=restorePublication(owner);
    if(restored?.image){
      restored.image='';
      rememberPublication(restored,owner);
    }
    setSaved(restored);
    setSeed(location.hash==='#create'&&previous===undefined?restored:undefined);
  },[account.checking,account.error,owner]);
  function resume(){
    setSeed(saved);
    go('#create');
  }
  function newDraft(){
    setSeed(undefined);
    go('#create');
  }
  const [hash,setHash] = useState(location.hash);
  useLayoutEffect(()=>{
    // Старая ссылка из установленного приложения открывает обычную ленту.
    if(hash==='#notifications')go('');
  },[hash]);
  const [editorPage,setEditorPage]=useState(()=>{
    const page=history.state?.editorPage;
    return location.hash==='#create'&&['address','search'].includes(page)?page:'';
  });
  function openEditorPage(page){
    if(location.hash!=='#create'||page===editorPage||history.state?.editorPage===page)return;
    // В истории хранится только имя шага. Поля остаются в Editor.
    history.pushState({...history.state,editorPage:page},'',location.href);
    returning.current=false;
    setEditorPage(page);
  }
  const [mobile,setMobile] = useState(compact.matches);
  const [topic,setTopic] = useState('');
  const [toast,setToast] = useState(null);
  const sequence=useRef(0), panel = useRef(), previous = useRef();
  const [reports,setReports]=useState({});
  const mutations=useRef(new Set());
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
  const hidden=item=>reports[item.id]??item.hidden;
  const items=created.filter(item=>!hidden(item));
  const hiddenCount=created.filter(hidden).length;
  function leavePanel() {
    setToast(null);
    history.replaceState({},'',location.href.split('#')[0]);
    setHash('');
    setEditorPage('');
    scrollFeedToTop();
  }
  const [receiptInfo,setReceipt]=useState(null);
  const receiptOpen=!!(owner&&receiptInfo?.owner===owner);
  async function report(id,reason) {
    const item=items.find(i=>i.id===id);
    if(!item||!owner)throw Error('Вход изменился');
    const started=revision();
    const receipt=await api.report(item,reason,owner);
    if(owner!==viewer.current)return;
    const temporary=receipt.hidden!==true;
    if(temporary)setReports(old=>({...old,[id]:true}));
    else accept({...item,hidden:true},started);
    leavePanel();
    setReceipt({owner,meeting:id,temporary,number:receipt.id,duplicate:receipt.duplicate});
    reload();
  }
  async function restore(id,temporary=false){
    if(!owner||owner!==viewer.current)return;
    try{
      const started=revision();
      const affected=created.filter(item=>item.hidden&&(!id||item.id===id));
      if(!temporary&&(id||affected.length))await api.restoreHidden(owner,id);
      if(owner!==viewer.current)return;
      for(const row of affected)accept({...row,hidden:false},started);
      setReports(old=>{
        if(!id)return {};
        const next={...old};
        delete next[id];
        return next;
      });
      notify(temporary?'Возвращено до перезагрузки':'Встреча снова в ленте',3000,'👀');
      reload();
    }catch(error){notify(error.message);}
  }
  const choosing = hash==='#communities';
  const [authOpen,setAuthOpen]=useState(false);
  const modal=authOpen&&!owner&&(step==='email'||step==='code');
  const onboarding=authOpen&&!owner&&(step==='age'||step==='intro');
  const personal=(hash==='#mine'&&(!!owner||step==='view'))||joining||onboarding;
  function beginLogin(){
    if(authOpen)return;
    history.pushState({...history.state,login:true},'',location.href);
    setStep('view');
    setAuthOpen(true);
  }
  function dismissLogin(){
    setAuthOpen(false);
    stopJoining();
    if(history.state?.login)history.back();
  }
  useLayoutEffect(()=>{
    if(hash==='#mine'&&!owner&&step!=='view'){
      history.replaceState({},'',location.pathname+location.search);
      setHash('');
      beginLogin();
    }
  },[hash,owner,step]);
  useLayoutEffect(()=>{
    if(!authOpen||!owner)return;
    setAuthOpen(false);
    if(history.state?.login)history.back();
  },[authOpen,owner]);
  const profileKey=hash.startsWith('#person-')?hash.slice(8):'';
  // При выборе вуза сохраняем введённые поля.
  const editorHash = choosing ? history.state?.editor : hash;
  const editing=draftReady&&editorHash==='#create';
  // После конца оставляем только открытые поля уже показанной встречи до ухода с экрана.
  const lastPublic=useRef(null);
  const current=items.find(item=>hash==='#meeting-'+item.id);
  const last=lastPublic.current;
  const finished=last&&hash==='#meeting-'+last.id&&!visibleInFeed(last,Date.now())?last:null;
  const selected=finished||current;
  useLayoutEffect(()=>{
    if(hash!=='#meeting-'+lastPublic.current?.id)lastPublic.current=null;
  },[hash]);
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
        const prior=lastPublic.current;
        if(error.status===404&&prior?.id===detailId&&!visibleInFeed(prior,Date.now())){
          tick(Date.now());
          forget(detailId);
          return;
        }
        forget(detailId);
        leavePanel();
        notify('Встреча недоступна');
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
  },[detailId,owner]);
  const checking=detailId&&verified!==detailId;
  const active=checking?null:selected;
  useLayoutEffect(()=>{
    if(!active?.listed||active.hidden||finished)return;
    const {id,title,place,theme,time,date,community}=active;
    // После завершения нельзя считать последнюю увиденную подпись по-прежнему открытой.
    const author={name:'Организатор',emoji:'👤'};
    lastPublic.current={id,title,place,theme,time,date,community,author,listed:true};
  },[active,finished]);
  const author=active&&meetingAuthor(active,account.user);
  const upcoming=items.filter(item=>visibleInFeed(item,now) &&
    !(checking&&detailMessage&&item.id===detailId) && inCommunity(item,community.id));
  useEffect(()=>{
    if(!active?.listed)return;
    const key=active.theme;
    setPrefs(state=>({...state,views:{...state.views,[key]:Math.min(6,(state.views[key]||0)+1)}}));
  },[active?.id]);
  const open = !!active || !!checking || editing || choosing || personal || !!profileKey;
  // Разделы занимают место ленты. Вложенные окна по-прежнему блокируют фон.
  const section=desktopSection(hash,{mobile,personal,editing,joining,onboarding});
  const dialog=!mobile&&open&&!section;
  const rootPage=!!section&&!editorPage&&(editing||step==='view');
  const showLoader=(!draftReady&&account.checking&&hash==='#create')||
    (loading&&!open&&(!upcoming.length||hash.startsWith('#meeting-')));
  const returning=useRef(false);
  const panelRoute=personal?'profile/'+step:editing&&!choosing&&editorPage?'#create/address':hash;
  const dismiss=usePageMotion({showLoader,open,route:open?panelRoute:'',mobile,topic,community:community.id,returning});
  const [stopping,setStopping]=useState(null);
  function onStop(item,signatureOnly=false){
    if(account.user)setStopping({owner:account.user.id,item,signatureOnly});
  }
  function onStopped({owner,item,signatureOnly}){
    setStopping(null);
    if(viewer.current!==owner){reload();return;}
    if(signatureOnly){
      const currentItem=created.find(m=>m.id===item.id&&m.mine);
      if(currentItem)accept({...currentItem,signatureVisible:false,avatarVisible:false},revision());
      reload();
      notify('Подпись скрыта',3000,'✅');
      return;
    }
    if(item){
      forget(item.id);
      if(location.hash==='#meeting-'+item.id)leavePanel();
    }else created.filter(m=>m.mine).forEach(m=>forget(m.id));
    reload();
    notify('Показ прекращён');
  }
  const profileTitle=step==='editCode'?'Код из почты':step==='age'?'Тебе есть 18 лет?':
    step==='intro'?'Знакомство':step==='account'?'Изменить профиль':'Профиль';
  const panelTitle=personal?profileTitle:profileKey?'Профиль':checking?'Встреча':choosing?'Выберите ленту':editing?(editorPage?'Адрес':'Новая встреча'):active?.title;
  function notify(message,duration=3000,emoji,action,audience=owner){
    setToast({message,duration,emoji,action,audience,sequence:++sequence.current});
  }
  async function logoutProfile(){
    await account.change('logout');
    if(location.hash==='#mine')leavePanel();
  }
  function go(next) {
    returning.current=false;
    if(joining)stopJoining();
    setToast(null);
    if(hash==='#notifications'&&!next){
      history.replaceState({},'',location.pathname+location.search);
      setHash('');
      return;
    }
    if(next==='#mine'&&!owner&&step!=='view'){beginLogin();return;}
    if(next==='#mine')setStep('view');
    if (hash===next) { if(panel.current)panel.current.scrollTop=0;return; }
    if (!open) previous.current = document.activeElement;
    const editor=next==='#communities' && editing ? editorHash : undefined;
    const page=editor||(choosing&&next===editorHash)?editorPage:'';
    setEditorPage(page);
    // По прямой ссылке за панелью может не быть ленты в истории браузера.
    const nested=!!(active||profileKey||personal)&&!editing&&!choosing&&next!=='#create';
    const push=!open||nested;
    history[push?'pushState':'replaceState']({panel:push||!!history.state?.panel,editor,editorPage:page,from:nested?hash:null},'',next);
    setHash(next);
  }
  function navigateSection(next){
    if(next==='#mine'&&!owner&&step!=='view'){beginLogin();return;}
    if(next===hash){
      if(!next)reset();
      if(next==='#mine')setStep('view');
      panel.current?.querySelector('.form-scroll')?.scrollTo(0,0);
      return;
    }
    // Выход из редактора размонтирует форму. В истории остаётся только маршрут.
    setStep('view');
    setEditorPage('');
    setSeed(next==='#create'?saved:undefined);
    setToast(null);
    previous.current=null;
    returning.current=false;
    history.pushState(next?{panel:true}:{},'',next||location.pathname+location.search);
    setHash(next);
    if(!next)reset();
  }
  function close() {
    returning.current=true;
    if(joining&&sending.current){stopJoining();return;}
    if(onboarding){
      if(step==='intro')setStep('age');else dismissLogin();
      return;
    }
    if(personal&&step==='editCode'){setStep('account');return;}
    if(joining){stopJoining();return;}
    if(personal&&step!=='view'&&account.user){setStep('view');return;}
    if(choosing && editing){go(editorHash);return;}
    if(editing&&editorPage){history.back();return;}
    dismiss(()=>{
      if(history.state?.panel)history.back();
      else {
        history.replaceState({},'',location.href.split('#')[0]);
        setHash('');
      }
    });
  }
  function reset() {
    setTopic('');
    scrollFeedToTop();
  }
  async function like(item,replaceId) {
    const ids=replaceId?[item.id,replaceId]:[item.id];
    if(!owner||owner!==viewer.current||ids.some(id=>mutations.current.has(id)))return;
    for(const id of ids)mutations.current.add(id);
    const started=revision();
    try {
      const {previous,...saved}=await api.interest(item,replaceId?true:!item.liked,owner,replaceId);
      if(viewer.current!==owner)return;
      detailWatch.current?.invalidate();
      if(saved.liked)departures.current.delete(item.id);
      else if(item.liked&&saved.liked===false)departures.current.add(item.id);
      if(replaceId&&saved.liked)departures.current.add(replaceId);
      if(previous)accept(previous,started);
      accept(saved,started);
      if(replaceId&&!previous)reload();
      return saved;
    }catch(error){
      if(viewer.current!==owner)return;
      if(error.status===401||error.code==='account')await account.refresh();
      reload();
      if(viewer.current===owner)throw error;
    }finally{for(const id of ids)mutations.current.delete(id);}
  }
  async function publish(data,contacts,publicSignature=false,approvedAvatar) {
    if(account.error)throw Error(account.error);
    if(account.checking)throw Error('Проверяем вход. Повторите через несколько секунд.');
    const draft=publicationDraft({...data,community:schoolById(account.user?.school)?.id||'all',district:null},seed?.draftId);
    setSaved(draft);
    setSeed(draft);
    const stored=rememberPublication(draft,owner);
    if(!emailEnabled){
      leavePanel();
      notify(stored?'Черновик сохранён':'Черновик сохранён до обновления страницы',4000);
      return;
    }
    if(!stored)notify('Черновик до перезагрузки',3000,'📝');
    if(schoolById(account.user?.school)){
      try{return await sendDraft(draft,account.user,contacts,publicSignature,approvedAvatar);}
      catch(error){
        if(error.status!==401&&error.status!==409)throw error;
        await account.refresh();
        throw error;
      }
    }
    intent.current=draft;
    if(!account.user){beginLogin();return;}
    setJoining(true);
    setStep('account');
  }
  async function finishProfile(user,warning,created){
    const draft=intent.current;
    const school=schoolById(user.school);
    if(!draft){
      if(school&&!hash)activateFeed(school);
      if(authOpen){
        if(warning||created)notify(warning||'Профиль создан',3000,undefined,undefined,user.id);
        return;
      }
      if(history.state?.from)history.back();else leavePanel();
      setStep('view');
      if(warning||created)notify(warning||'Профиль создан',3000,undefined,undefined,user.id);
      return;
    }
    if(location.hash!=='#create'||sending.current)return;
    if(!school){setJoining(true);setStep('account');return;}
    // Показываем подпись автору до явного нажатия «Опубликовать».
    if(viewer.current===user.id){
      setSeed(draft);
      stopJoining();
    }
    if(warning)notify(warning);
  }
  async function sendDraft(draft,user,contacts,publicSignature,approvedAvatar){
    if(sending.current)return;
    sending.current=true;
    try{
      const {draftId,...data}=draft;
      const ticket={profileId:user.id,draftId,contacts};
      if(location.hash!=='#create')return;
      const signature={publicSignature,approvedAvatar,author:publicationAuthor(user)};
      await saveMeeting({...data,...publicationFeed(user),...signature},ticket);
      if(viewer.current!==user.id)return;
      forgetPublication(user.id);
      setSaved(undefined);
      stopJoining();
    }finally{sending.current=false;}
  }
  function discardConflict(){
    forgetPublication(owner);
    setSaved(undefined);
    setSeed(undefined);
    leavePanel();
  }
  async function saveMeeting(data,ticket,warning){
    const started=revision();
    const item=await api.save(data,ticket);
    if(ticket&&viewer.current!==ticket.profileId)return;
    if(item.draftConflict){
      reload();
      throw Object.assign(Error('Уже опубликована другая версия встречи. Правки остались в черновике.'),{conflict:item});
    }
    if(ticket.contacts?.saveTelegram)account.refreshContacts();
    accept(item,started);
    if(item.listed){
      const destination=feeds.find(feed=>feed.id===item.community);
      if(ticket&&destination){
        setCommunity(destination);
        try{localStorage.setItem('tusovki-community',destination.id);}catch{}
      }
      reset();
    }
    tick(Date.now());
    if(location.hash==='#create'){
      leavePanel();
      setSeed(undefined);
      notify(warning?'Создано. '+warning:'Создано',warning?6000:3000,warning?'📷':undefined,undefined,ticket.profileId);
      return;
    }
    notify(warning?'Встреча опубликована. '+warning:'Встреча опубликована',warning?6000:3000,warning?'📷':'✅',undefined,ticket.profileId);
  }
  useEffect(()=>{
    const resize = ()=>setMobile(compact.matches);
    const navigate = ()=>{
      if(authOpen&&!history.state?.login){
        setAuthOpen(false);
        if(!viewer.current)stopJoining();
        if(location.hash===hash)return;
      }
      returning.current=true;
      const page=location.hash==='#create'?history.state?.editorPage:'';
      setEditorPage(['address','search'].includes(page)?page:'');
      if(location.hash==='#create'&&hash==='#create')return;
      stopJoining();
      if(location.hash==='#create')setSeed(restorePublication(viewer.current));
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
  },[hash,authOpen]);
  useEffect(()=>{
    if (!open||rootPage) return;
    const panelKey = e=>{
      if(e.defaultPrevented||document.querySelector('.sheet-layer,dialog[open],[role=menu]'))return;
      if(e.key==='Escape'){close();return;}
      if(!dialog||e.key!=='Tab'||!panel.current)return;
      cycleFocus(panel.current,e);
    };
    window.addEventListener('keydown',panelKey);
    return ()=>window.removeEventListener('keydown',panelKey);
  },[open,dialog,rootPage,hash,step,joining,editorPage]);
  useLayoutEffect(()=>{
    if (open) {
      panel.current.scrollTop=0;
      if(!['code','editCode'].includes(step)&&!(editing&&panel.current.contains(document.activeElement)))panel.current.focus({preventScroll:true});
    } else {
      previous.current?.focus({preventScroll:true});
      previous.current=null;
    }
  },[hash,open,personal?step:null]);
  // Прямая ссылка проверяется после первого успешного ответа, отдельно от фокуса панели.
  const warned=useRef('');
  useEffect(()=>{
    if(!hash.startsWith('#meeting-')||selected){warned.current='';return;}
    if(!missingMeeting(hash,!!selected,loading,status,warned.current))return;
    warned.current=hash;
    notify('Встреча недоступна');
  },[hash,!!selected,loading,status]);
  function content(){
    return <aside id="side" data-screen={personal||profileKey?'profile':active?'detail':choosing?'communities':editing?'editor':'other'}
      ref={panel} tabIndex={-1} data-page={section||undefined} aria-label={panelTitle}
      role={dialog?'dialog':section?'main':undefined} aria-modal={dialog||undefined}>
      {!(onboarding&&step==='age')&&<PageHeader rootPage={rootPage} canClose={!mobile&&!joining&&!onboarding&&!(personal&&step!=='view')&&!editorPage&&!(choosing&&editing)&&!history.state?.from} backLabel="Назад" back={close} title={personal?profileTitle:active?null:panelTitle}>
        {personal&&step==='view'&&<ProfileMenu key={owner+':'+account.expires} ownerEmail={account.ownerEmail} onLogout={account.user?logoutProfile:undefined}/>}
        {!personal&&active&&<OrganizerBadge key={active.id} person={author} school={schoolById(active.community)} mobile={mobile}/>}
        {!personal&&!finished&&active?.listed&&<MeetingMenu account={account} reload={reload} onLogin={owner?undefined:()=>go('#mine')} onStop={owner&&active.mine?()=>onStop(active):undefined}
          onHideSignature={owner&&active.mine&&active.signatureVisible===true?()=>onStop(active,true):undefined}
          notify={notify} key={active.id+':'+owner} item={active} report={report} mobile={mobile} user={account.user} {...{like,now}}/>}
      </PageHeader>}
      {personal&&<Profile mobile={mobile} dismiss={dismissLogin} onSchool={activateFeed} finishProfile={finishProfile} publishing={joining} resume={saved?resume:undefined}
        {...{account,items,step,setStep,go,newDraft,notify,now,status}}/>}
      {!personal&&profileKey&&<PublicProfile key={profileKey+':'+owner} user={account.user} {...{profileKey,items,go,now}}/>}
      {choosing&&<CommunityList current={community} select={selectCommunity}/>}
      {editing&&!personal&&<Editor {...{editorPage,openEditorPage,account}} key={editorHash+':'+owner} hidden={choosing} publish={publish}
        discardConflict={discardConflict} seed={seed} notify={notify}/>}
      {!personal&&checking&&(detailMessage?<Fragment>
        <EmptyState emoji="⏳" title="Обнови встречу" caption={detailMessage}/>
        <ActionBar><Button fullWidth family="neutral" onClick={()=>{explain('');detailWatch.current?.refresh();}}>Обновить встречу</Button></ActionBar>
      </Fragment>:<Loader/>)}
      {!personal&&active&&<Detail left={departures.current.has(active.id)} contactsEnabled={account.contactsEnabled} key={active.id+':'+owner+':'+account.expires} item={active} user={account.user} onLogin={()=>go('#mine')} {...{notify,like,reload}} now={finished?Date.now():now}/>}
    </aside>;
  }
  if(showLoader&&!modal)return <Loader/>;
  // Клик по фону не должен сбрасывать поля встречи или профиля.
  const protectForm=(editing&&!choosing)||(personal&&step!=='view');
  const offline=!navigator.onLine||/^Нет сети/.test(status);
  return <LikesContext.Provider value={prefs.likes}>
    <PageShell open={open}>
      {!mobile&&<DesktopNav profile={account.user} section={section} navigate={navigateSection} inert={dialog}>
        <CreateButton key={owner} id="desktop-create" label="Создать встречу" current={section==='#create'}
          newDraft={()=>navigateSection('#create')} resume={saved&&!editing?()=>navigateSection('#create'):undefined}/>
      </DesktopNav>}
      <Feed mobile={mobile}
        account={account.user} preferences={prefs} toggleCommunity={()=>choosing?close():go('#communities')}
        items={upcoming} pendingId={checking?detailId:null} inert={open}
        setTopic={next=>{if(next!==topic){scrollFeedToTop();setTopic(next);}}} {...{topic,restore,hiddenCount,status,now,community,choosing,active,go}}/>
      {mobile&&!open&&<nav id="dock" aria-label="Основная навигация">
        <CreateButton key={owner} newDraft={newDraft} resume={saved?resume:undefined}/>
      </nav>}
      {dialog&&<div className="panel-shade" aria-hidden="true" onClick={protectForm?undefined:close}/>}
      {open&&content()}
    </PageShell>
    {receiptOpen&&<ReportReceipt receipt={receiptInfo} mobile={mobile}
      close={()=>setReceipt(null)} restore={()=>{
        setReceipt(null);
        restore(receiptInfo.meeting,receiptInfo.temporary);
      }}/>}
    {modal&&<ProfileForm {...{account,step,setStep}} dismiss={dismissLogin}
      finish={(warning,user)=>finishProfile(user,warning,false)}/>}
    <InstallPrompt enabled={!authOpen&&!!account.contactsEnabled&&!receiptOpen&&!open&&!stopping&&!toast&&!status&&!hash&&!account.checking}/>
    {stopping&&<StopDialog viewer={owner} target={stopping} dismiss={()=>setStopping(null)} done={onStopped}/>}
    {toast?<Notification key={toast.sequence} {...toast} onDismiss={()=>setToast(null)}/>:
      !open&&status&&<Notification message={offline?'Нет сети':'Лента не обновилась'} emoji={offline?'📡':'⚠️'} duration={0}
        action={{label:'Повторить',onClick:reload}}/>}
  </LikesContext.Provider>;
}
// Админка открывается отдельным документом. Ленту и черновики в ней не загружаем.
const dark=matchMedia('(prefers-color-scheme: dark)');
function syncContrast(){document.documentElement.dataset.contrast=dark.matches?'contrast':'default';}
syncContrast();
dark.addEventListener('change',syncContrast);
const admin=new URLSearchParams(location.search).has('admin');
if(admin)document.title='Модерация · Тусовка';
createRoot(document.getElementById('root')).render(admin?<Admin/>:<App/>);
