import {Notifications} from './notifications.jsx';
import {InstallPrompt} from './install.jsx';
import {usePageMotion} from './motion.jsx';
import {useViewport} from './viewport.jsx';
import {CreateButton} from './create-button.jsx';
import {useScrollEdges} from './scroll-edges.jsx';
import {StopDialog} from './personal-data.jsx';
import {Profile,ProfileMenu,AdultAccess} from './profile.jsx';
import {Avatar,Author,Glyph} from './person.jsx';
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
import {fromMessage} from '../src/experience.mjs';
import {visibleInFeed} from '../src/promotion.mjs';
import {compact, Loader} from './ui.jsx';
import {LikesContext} from './cards.jsx';
import {CommunityList, Feed} from './feed.jsx';
import {MeetingMenu,ReportReceipt} from './meeting-menu.jsx';
import {Editor} from './editor.jsx';
import {Detail} from './detail.jsx';
import {Admin} from './moderation.jsx';

function scrollFeedToTop(){
  document.getElementById('page-scroll').scrollTo(0,0);
}
function PageShell({open,children}){
  return <div className={open?'layout split':'layout'}>{children}</div>;
}
function PageHeader({title,backLabel,back,children}){
  return <div className="panel-controls">
    <button type="button" id="close" aria-label={backLabel} onClick={back}><Glyph name="alt-arrow-left" size={24}/></button>
    {title&&<h2>{title}</h2>}{children}
  </div>;
}

function App(){
  const account=useEmail();
  if(account.checking)return <Loader/>;
  if(account.user?.ageStatus)return <AdultAccess key={account.user.id} account={account}/>;
  return <MeetingApp account={account}/>;
}

function MeetingApp({account}) {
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
  const viewer=useRef();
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
  const intent=useRef(null),sending=useRef(false);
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
      resetViewer();
      setReports({});
      setReceipt(null);
      if(previous===null&&owner&&account.signedInHere&&intent.current){
        rememberPublication(intent.current,owner);
        forgetPublication(null);
        // Передаём черновик профилю до очистки намерения, даже если React
        // объединил ответ регистрации и возврат к форме в один рендер.
        if((account.contactsEnabled||intent.current.image)&&schoolById(account.user.school)){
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
    setSaved(restored);
    setSeed(location.hash==='#create'&&previous===undefined?restored:undefined);
  },[account.checking,account.error,owner]);
  function resume(){
    setSeed(saved);
    go('#create');
  }
  function newDraft(title,image){
    setSeed({...fromMessage(title),image});
    go('#create');
  }
  const [hash,setHash] = useState(location.hash);
  useLayoutEffect(()=>{
    // Старая ссылка из установленного приложения открывает обычную ленту.
    if(!import.meta.meetingNotifications&&hash==='#notifications')go('');
  },[hash]);
  const [editorPage,setEditorPage]=useState(()=>{
    const page=history.state?.editorPage;
    return location.hash==='#create'&&['address','search'].includes(page)?page:'';
  });
  function openEditorPage(page){
    if(location.hash!=='#create'||page===editorPage||history.state?.editorPage===page)return;
    // В истории хранится только имя шага. Поля и выбранное фото остаются в Editor.
    history.pushState({...history.state,editorPage:page},'',location.href);
    returning.current=false;
    setEditorPage(page);
  }
  const [mobile,setMobile] = useState(compact.matches);
  const [topic,setTopic] = useState('');
  const [toast,setToast] = useState(null);
  const sequence=useRef(0), panel = useRef(), previous = useRef(), editorBack=useRef();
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
  const personal=hash==='#mine'||joining;
  const profileKey=hash.startsWith('#person-')?hash.slice(8):'';
  // При выборе вуза из формы сохраняем в ней даже загруженное фото.
  const editorHash = choosing ? history.state?.editor : hash;
  const editing=draftReady&&editorHash==='#create';
  const selected = items.find(item=>hash==='#meeting-'+item.id);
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
  const author=active&&meetingAuthor(active,account.user);
  const upcoming=items.filter(item=>visibleInFeed(item,now) &&
    !(checking&&detailMessage&&item.id===detailId) && inCommunity(item,community.id));
  useEffect(()=>{
    if(!active?.listed)return;
    const key=active.theme;
    setPrefs(state=>({...state,views:{...state.views,[key]:Math.min(6,(state.views[key]||0)+1)}}));
  },[active?.id]);
  const open = !!active || !!checking || editing || choosing || personal || !!profileKey;
  const showLoader=(!draftReady&&account.checking&&hash==='#create')||
    (loading&&!open&&(!upcoming.length||hash.startsWith('#meeting-')));
  const returning=useRef(false);
  const panelRoute=personal?'profile/'+step:editing&&!choosing&&editorPage?'#create/address':hash;
  const dismiss=usePageMotion({showLoader,open,route:open?panelRoute:'',mobile,topic,community:community.id,returning});
  const [stopping,setStopping]=useState(null);
  function onStop(item){
    if(account.user)setStopping({owner:account.user.id,item});
  }
  function onStopped({owner,item}){
    setStopping(null);
    if(account.user?.id!==owner){reload();return;}
    if(item){
      forget(item.id);
      if(location.hash==='#meeting-'+item.id)leavePanel();
    }else created.filter(m=>m.mine).forEach(m=>forget(m.id));
    reload();
    notify('Показ прекращён');
  }
  const profileTitle=['code','editCode'].includes(step)?'Код из почты':step==='email'?'Вход':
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
  function close() {
    returning.current=true;
    if(joining&&sending.current){stopJoining();return;}
    if(personal&&step==='code'){setStep('email');return;}
    if(personal&&step==='editCode'){setStep('account');return;}
    if(joining){stopJoining();return;}
    if(personal&&step==='intro'){setStep('email');return;}
    if(personal&&step!=='view'&&account.user){setStep('view');return;}
    if(choosing && editing){go(editorHash);return;}
    if(editing&&editorPage){history.back();return;}
    if(editing&&editorBack.current){editorBack.current();return;}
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
  async function publish(data,contacts,prepareOnly=false,approvedCover) {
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
    if(prepareOnly)return;
    if(schoolById(account.user?.school)){
      try{return await sendDraft(draft,account.user,false,'',contacts,approvedCover);}
      catch(error){
        if(error.status!==401&&error.status!==409)throw error;
        await account.refresh();
        throw error;
      }
    }
    intent.current=draft;
    setJoining(true);
    setStep(account.user?'account':'view');
  }
  async function finishProfile(user,warning,created){
    const draft=intent.current;
    const school=schoolById(user.school);
    if(!draft){
      if(school)activateFeed(school);
      if(history.state?.from)history.back();else leavePanel();
      setStep('view');
      if(warning||created)notify(warning||'Профиль создан',3000,undefined,undefined,user.id);
      return;
    }
    if(location.hash!=='#create'||sending.current)return;
    if(!school){setStep('account');return;}
    // После входа гость решает, какие контакты показать участникам.
    if(account.contactsEnabled||draft.image){
      if(viewer.current===user.id){
        setSeed(draft);
        stopJoining();
      }
      if(warning)notify(warning);
      return;
    }
    try{await sendDraft(draft,user,true,warning);}
    catch(error){
      if(intent.current!==draft)return;
      setSeed({...draft,error:error.message,errorCode:error.code,conflict:error.conflict});
      stopJoining();
    }
  }
  async function sendDraft(draft,user,afterLogin=false,warning='',contacts,approvedCover){
    if(sending.current)return;
    sending.current=true;
    try{
      const {draftId,...data}=draft;
      const ticket={profileId:user.id,draftId,contacts,approvedCover};
      if(location.hash!=='#create'||(afterLogin&&intent.current!==draft))return;
      await saveMeeting({...data,...publicationFeed(user),author:publicationAuthor(user)},ticket,warning);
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
      returning.current=true;
      const page=location.hash==='#create'?history.state?.editorPage:'';
      setEditorPage(['address','search'].includes(page)?page:'');
      if(location.hash==='#create'&&editorBack.current)return;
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
  },[]);
  useEffect(()=>{
    if (!open) return;
    const escape = e=>{if(e.key==='Escape' && !document.querySelector('.sheet-layer,dialog[open]')) close();};
    window.addEventListener('keydown',escape);
    return ()=>window.removeEventListener('keydown',escape);
  },[open,mobile,hash,step,joining,editorPage]);
  useLayoutEffect(()=>{
    if (open) {
      panel.current.scrollTop=0;
      if(!['code','editCode'].includes(step)&&!(editing&&panel.current.contains(document.activeElement)))panel.current.focus({preventScroll:true});
    } else {
      previous.current?.focus({preventScroll:true});
      previous.current=null;
    }
  },[hash,open,step]);
  // Прямая ссылка проверяется после первого успешного ответа, отдельно от фокуса панели.
  const warned=useRef('');
  useEffect(()=>{
    if(!hash.startsWith('#meeting-')||selected){warned.current='';return;}
    if(!missingMeeting(hash,!!selected,loading,status,warned.current))return;
    warned.current=hash;
    notify('Встреча недоступна');
  },[hash,!!selected,loading,status]);
  function content(){
    const toProfile=active?.mine?'#mine':author?.publicId?'#person-'+author.publicId:null;
    return <aside id="side" data-screen={personal||profileKey?'profile':active?'detail':choosing?'communities':editing?'editor':'other'}
      ref={panel} tabIndex={-1} aria-label={panelTitle} role={mobile?undefined:'region'}>
      <PageHeader backLabel={personal&&step==='code'?'Вернуться к вводу почты':'Назад'} back={close} title={active?null:panelTitle}>
        {personal&&(step==='view'||step==='email')&&<ProfileMenu key={owner+':'+account.expires} ownerEmail={account.ownerEmail} onLogout={account.user?logoutProfile:undefined}/>}
        {active&&<button data-box-control="" data-appearance="ghost" className="person-title" type="button" disabled={!toProfile} onClick={()=>go(toProfile)}>
          <Avatar person={author}/><Author person={author}/>
        </button>}
        {active?.listed&&<MeetingMenu account={account} reload={reload} onLogin={owner?undefined:()=>go('#mine')} onStop={owner&&active.mine?()=>onStop(active):undefined}
          notify={notify} key={active.id+':'+owner} item={active} report={report} mobile={mobile} user={account.user} {...{like,now}}/>}
      </PageHeader>
      {personal&&<Profile onSchool={activateFeed} finishProfile={finishProfile} publishing={joining} resume={saved?resume:undefined}
        {...{account,items,step,setStep,go,newDraft,notify,now,status}}/>}
      {profileKey&&<PublicProfile key={profileKey+':'+owner} user={account.user} {...{profileKey,items,go,now}}/>}
      {choosing&&<CommunityList current={community} select={selectCommunity}/>}
      {editing&&!joining&&<Editor {...{editorPage,openEditorPage,account}} backRef={editorBack} key={editorHash+':'+owner} hidden={choosing} publish={publish}
        discardConflict={discardConflict} seed={seed} notify={notify}/>}
      {checking&&(detailMessage?<Fragment>
        <EmptyState emoji="⏳" title="Обнови встречу" caption={detailMessage}/>
        <ActionBar><Button fullWidth family="neutral" onClick={()=>{explain('');detailWatch.current?.refresh();}}>Обновить встречу</Button></ActionBar>
      </Fragment>:<Loader/>)}
      {active&&<Detail contactsEnabled={account.contactsEnabled} key={active.id+':'+owner+':'+account.expires} item={active} user={account.user} onLogin={()=>go('#mine')} {...{notify,like,now,reload}}/>}
    </aside>;
  }
  if(showLoader)return <Loader/>;
  const offline=!navigator.onLine||/^Нет сети/.test(status);
  return <LikesContext.Provider value={prefs.likes}>
    <PageShell open={open}>
      <Feed notices={import.meta.meetingNotifications&&owner&&account.contactsEnabled
          ?<Notifications key={owner} profileId={owner} go={go} onLaunch={hash==='#notifications'}/>:null}
        account={account.user} preferences={prefs} toggleCommunity={()=>choosing?close():go('#communities')}
        items={upcoming} pendingId={checking?detailId:null} inert={open&&mobile}
        setTopic={next=>{if(next!==topic){scrollFeedToTop();setTopic(next);}}} {...{topic,restore,hiddenCount,status,now,community,choosing,active,go}}/>
      {!(open&&(mobile||personal||editing))&&<nav id="dock" aria-label="Основная навигация">
        <CreateButton key={owner} newDraft={newDraft} resume={saved?resume:undefined}/>
      </nav>}
      {open&&content()}
    </PageShell>
    {receiptOpen&&<ReportReceipt receipt={receiptInfo} mobile={mobile}
      close={()=>setReceipt(null)} restore={()=>{
        setReceipt(null);
        restore(receiptInfo.meeting,receiptInfo.temporary);
      }}/>}
    <InstallPrompt enabled={!!account.contactsEnabled&&!receiptOpen&&!open&&!stopping&&!toast&&!status&&!hash&&!account.checking}/>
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
