import {photoSource,storyPhoto,brandSource} from '../src/artwork.mjs';
import {api,editableImage,staticDemo} from '../src/api.mjs';
import {reasons,boardLastDate} from '../src/validation.mjs';
import {createElement,Fragment,Fragment as ReactFragment,createContext,useContext,useEffect,useLayoutEffect,useRef,useState,createPortal,createRoot,BoxUIProvider,Button,IconButton,Icon} from '../vendor/ui.js';
import {communities,cityExamples,loadCommunity,inCommunity} from '../src/communities.mjs';
import { ended,timing,symbol,localISO,minute,parseMessage,fromMessage,repeatDraft,readInvitation,relevance,interestStats } from '../src/experience.mjs';
import { storyURL,drawStory } from '../src/story.mjs';
import { startsAt,designs,activeUntil,offers,quote,applyChoice,rankFeed } from '../src/promotion.mjs';
import { rankThemes, matches, resizePhoto, themes, examples,
  detectTheme, yakutskNow, when, groupTarget, groupLink } from '../src/meetings.mjs';

const board=!!api.board;
const previewBoard=document.documentElement.dataset.deployment==='review';
const testPayments=previewBoard&&document.documentElement.dataset.testPayments==='true';
const limit=(n,min,max)=>Math.max(min,Math.min(n,max));
const themeIcons = {
  sport:'running',games:'gamepad',anime:'cat',coffee:'cup-hot',music:'music-note',photo:'camera',study:'book',other:'widget'
};
const compact = matchMedia('(max-width:979px)');
const demoItems=examples;
function designOf(item) {
  return Object.hasOwn(designs,item.design)?item.design:'plain';
}
const icon = (name,size=20) => <Icon name={name} size={size} iconStyle={['magnifier','alt-arrow-right'].includes(name)?'linear':'bold'}/>;
function CategoryIcon({theme}) {
  return <span className={'category '+theme}><Icon name={themeIcons[theme]} size={16}/></span>;
}
function Action({children,...props}) {
  return <Button className="action" family="static" size="l" fullWidth {...props}>{children}</Button>;
}
function RoundButton({name,label,size=20,...props}) {
  return <IconButton family="neutral" appearance="soft" size="xs" icon={icon(name,size)}
    aria-label={label} title={label} {...props}/>;
}
function BoardCover({item}){
  const root=useRef();
  const [source,setSource]=useState('');
  useEffect(()=>{
    let url;
    const controller=new AbortController();
    const observer=new IntersectionObserver(entries=>{
      if(!entries.some(entry=>entry.isIntersecting))return;
      observer.disconnect();
      api.cover(item,controller.signal).then(blob=>{
        if(controller.signal.aborted)return;
        url=URL.createObjectURL(blob);
        setSource(url);
      }).catch(()=>{}); // При отказе остаётся обложка категории.
    });
    observer.observe(root.current);
    return ()=>{
      controller.abort();
      observer.disconnect();
      if(url)URL.revokeObjectURL(url);
    };
  },[]);
  return <div className="cover" ref={root}>{source?<img src={source} alt="" onError={()=>setSource('')}/>:
    <span className={'auto-cover '+item.theme} aria-hidden="true">{symbol(item)}</span>}</div>;
}
function Cover({item}) {
  const src=board?item.image:photoSource(item);
  const [failed,setFailed]=useState(null);
  if(board && item.photo)return <BoardCover key={item.id+":"+item.version} item={item}/>;
  return <div className="cover">{src && failed!==src
    ? <img src={src} alt="" onError={()=>setFailed(src)} className={item.sample?'sample-'+item.id:undefined}/>
    : <span className={'auto-cover '+item.theme} aria-hidden="true">{symbol(item)}</span>}</div>;
}
function Time({item,expanded=false}) {
  const label=expanded?when(item,true):timing(item,Date.now());
  return <time className={label==='Идёт сейчас'?'live-time':undefined} title={when(item,true)}
    dateTime={item.date+'T'+item.time+'+09:00'}>{label}</time>;
}
const LikesContext=createContext({});
function CardFace({item,promoted}) {
  const {liked,count}=interestStats(item,useContext(LikesContext));
  const interestLabel='Нажали «Я бы пошёл» — '+count+(liked?' (включая вас)':'');
  return <>
    {promoted && <span className="hot-badge" aria-hidden="true">🔥</span>}
    <Cover item={item}/>
    <div className="summary">
      <h2>{item.title}</h2>
      <div className="card-stats">
        <div className="meta">
          {item.sample && <span className="demo-label">Пример</span>}
          <Time item={item}/>
          <span className="location"><span title={item.place}>{item.shortPlace || item.place}</span></span>
        </div>
        <span className="interest-count" data-liked={liked||undefined} title={interestLabel} role="img" aria-label={interestLabel}>
          {icon('heart',15)}{count}
        </span>
      </div>
    </div>
  </>;
}
function Meeting({item,selected,go,top}) {
  const hash = '#meeting-'+item.id;
  return <article>
    <a className="row" data-promoted={top || undefined} aria-description={top?'В топе':undefined} href={hash} aria-current={selected || undefined} onClick={e=>{
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      go(hash);
    }}>
      <CardFace item={item} promoted={top}/>
    </a>
  </article>;
}
function CommunityMark({place}) {
  return place.logo && !staticDemo
    ? <img className="place-mark" data-school={place.id} width="28" height="28" src={'assets/'+place.logo} alt=""/>
    : <span className="place-mark">{icon(place.icon||'square-academic-cap',20)}</span>;
}

function CommunityTitle({current,open,toggle}) {
  return <div className="feed-title" data-length={current.name.length>9?'long':current.name.length>5?'medium':'short'}>
    <h1>Тусовки</h1>
    <button type="button" className="select-community" title={current.name} aria-haspopup="dialog"
      aria-label={'Выбрать ленту. Сейчас '+current.name} aria-expanded={open} onClick={toggle}>
      <CommunityMark place={current}/><span>{current.name}</span><Icon name="alt-arrow-down" size={24} iconStyle="linear"/>
    </button>
  </div>;
}

function CommunityList({current,select}) {
  return <div className="communities">
    {communities.map((place,i)=><ReactFragment key={place.id}>
      {place.section && communities[i-1]?.section!==place.section && <h3>{place.section}</h3>}
      <button type="button" aria-pressed={current.id===place.id} data-community={place.id}
        onClick={()=>select(place)}>
        <CommunityMark place={place}/>
        <span>{place.name}{place.about && <small>{place.about}</small>}</span>
        {current.id===place.id && icon('check-circle',22)}
      </button>
    </ReactFragment>)}
  </div>;
}

function CategoryStrip({items,topic,setTopic}) {
  const ref=useRef();
  const ids=rankThemes(items);
  const order=ids.join('|');
  useLayoutEffect(()=>{
    const el=ref.current;
    function update(){
      el.toggleAttribute('data-left',el.scrollLeft>1);
      el.toggleAttribute('data-right',el.scrollWidth-el.clientWidth-el.scrollLeft>1);
    }
    function wheel(e){
      if(e.ctrlKey||e.shiftKey||Math.abs(e.deltaX)>=Math.abs(e.deltaY)||!e.deltaY)return;
      const before=el.scrollLeft;
      el.scrollLeft+=e.deltaY*(e.deltaMode===1?16:1);
      if(el.scrollLeft!==before)e.preventDefault();
    }
    const observer=new ResizeObserver(update);
    observer.observe(el);
    for(const chip of el.children)observer.observe(chip);
    el.addEventListener('scroll',update,{passive:true});
    el.addEventListener('wheel',wheel,{passive:false});
    update();
    return ()=>{observer.disconnect();el.removeEventListener('scroll',update);el.removeEventListener('wheel',wheel);};
  },[order]);
  useLayoutEffect(()=>{
    const bar=ref.current;
    const chip=bar.querySelector('[aria-pressed=true]');
    if(!chip)return;
    const {left,right}=chip.getBoundingClientRect(),frame=bar.getBoundingClientRect();
    const delta=!topic?-bar.scrollLeft:left<frame.left+32?left-frame.left-32:Math.max(0,right-frame.right+32);
    if(delta)bar.scrollBy({left:delta,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  },[topic,order]);
  return <nav id="filters" aria-label="Категории" ref={ref}>
    {ids.map(id=><Button key={id} size="xxs" family="neutral" className="chip"
      aria-pressed={topic===id} startIcon={id ? <CategoryIcon theme={id}/> : null}
      onClick={()=>setTopic(id)}>{themes[id] || 'Все'}</Button>)}
  </nav>;
}

function FloatingField({label,action,multiline=false,className='',...props}) {
  const Field=multiline?'textarea':'input';
  const id=props.id||'event-'+props.name;
  return <div className={'float-field '+className}>
    <div className="field-body">
      <Field placeholder=" " {...props} id={id}/>
      <label htmlFor={id}>{label}</label>
    </div>
    {action}
  </div>;
}

function Feed({status,reload,createMeeting,community,choosing,toggleCommunity,items,active,go,inert,query,setQuery,topic,setTopic,reset,hiddenCount,restore,now,preferences}) {
  const results = items.filter(item=>matches(item,topic,query));
  return <main id="feed" inert={inert}>
    <header>
      <CommunityTitle current={community} open={choosing} toggle={toggleCommunity}/>
      <div className="search">
        {icon('magnifier',22)}
        <input id="query" type="search" placeholder="Поиск встреч" aria-label="Поиск встреч"
          maxLength={100} value={query} onChange={e=>setQuery(e.target.value)}
          onKeyDown={e=>{if(e.key==='Escape')setQuery('')}}/>
      </div>
      <CategoryStrip key={community.id} {...{items,topic,setTopic}}/>
      <div className="feed-status" role="status">
        <span>{staticDemo?'Демо · встречи вымышлены':status || (board?previewBoard?'Проверка · локально':'Афиша Якутска':'Локальный сервер')}</span>
        {staticDemo && <a href={new URL('../credits.html',import.meta.url).href}>Лицензии</a>}
        {!staticDemo && status && status!=='Загрузка…' && <button type="button" onClick={reload}>Повторить</button>}
        {!staticDemo && !status && <button type="button" onClick={()=>go('#mine')}>Мои встречи</button>}
        {!staticDemo && !status && <button type="button" className="reload-feed" onClick={reload}>Обновить</button>}
      </div>
      <span className="sr-only" aria-live="polite">Найдено встреч · {results.length}</span>
    </header>
    <section id="list" aria-label="Публичные встречи">
      {rankFeed(relevance(results,now,preferences),now).map(item=><Meeting key={item.id} item={item} top={!!activeUntil(item,now)} selected={active===item} go={go}/>)}
    </section>
    {board && !status && !items.length && !topic && !query ? <section id="empty">
      <h2>Пока нет встреч</h2><p>Создайте первую встречу или выберите другую ленту.</p>
      <Action onClick={createMeeting}>Создать встречу</Action>
    </section> : !results.length && !status && <section id="empty">
      <h2>Встреч не нашлось</h2><p>Выберите другую категорию или измените запрос.</p>
      <Action onClick={reset}>Сбросить фильтры</Action>
    </section>}
    {hiddenCount>0 && <button type="button" className="text-btn" onClick={restore}>Вернуть скрытые встречи · {hiddenCount}</button>}
  </main>;
}

async function copyText(text,notice,notify) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const field = document.createElement('textarea');
    field.value = text;
    field.readOnly = true;
    document.querySelector('#detail').append(field);
    field.select();
    if (!document.execCommand('copy')) {notify('Скопируйте выделенный текст');return;}
    field.remove();
  }
  notify(notice);
}
function Info({name,title,caption,children}) {
  return <div className="info">
    <span className="symbol"><Icon name={name} size={26}/></span>
    <div className="info-text"><strong>{title}</strong><small>{caption}</small></div>
    {children}
  </div>;
}
function BottomSheet({label,close,children,centered=false}) {
  const dialog=useRef(),sheet=useRef(),start=useRef(),leaving=useRef(false);
  const motion=useRef(),shade=useRef(),firstFrame=useRef(),fade=useRef();
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  function freeze() {
    const el=sheet.current;
    cancelAnimationFrame(firstFrame.current);
    if(fade.current){
      const alpha=getComputedStyle(shade.current).opacity;
      fade.current.cancel();fade.current=null;
      shade.current.style.opacity=alpha;
    }
    const transform=getComputedStyle(el).transform;
    const offset=transform==='none'?0:new DOMMatrixReadOnly(transform).m42;
    motion.current?.cancel();
    el.style.transform='translate3d(0,'+offset+'px,0)';
    return offset;
  }
  function animate(from,to,ms,finish,opening=false) {
    const el=sheet.current;
    motion.current?.cancel();
    const transform=y=>'translate3d(0,'+y+'px,0)';
    if(reduced){el.style.transform=transform(to);finish?.();return;}
    // WebKit не должен рисовать конечное положение перед стартом анимации.
    const hidden={opacity:0,transform:'scale(.97)'},visible={opacity:1,transform:'none'};
    const frames=centered ? (opening?[hidden,visible]:[visible,hidden])
      : [{transform:transform(from)},{transform:transform(to)}];
    el.style.transform=frames[0].transform;
    const animation=el.animate(frames,{
      fill:'both',duration:centered?190:ms,easing:centered?'ease-out':opening?'cubic-bezier(.32,.06,.28,1)':to?'cubic-bezier(.36,0,.72,.48)':'cubic-bezier(.22,.72,.16,1)'
    });
    motion.current=animation;
    animation.onfinish=()=>{
      if(!el.isConnected || motion.current!==animation)return;
      el.style.transform=transform(to);
      animation.cancel();motion.current=null;
      finish?.();
    };
  }
  function exit(after=close) {
    if(leaving.current)return;
    leaving.current=true;
    const height=sheet.current.offsetHeight,offset=freeze();
    const duration=centered?190:limit(295*(1-offset/height),135,295);
    shade.current.style.transitionDuration=reduced?'0ms':duration+'ms';
    shade.current.style.opacity='0';
    animate(offset,height+20,duration,after);
  }
  function begin(y,type) {
    if(centered || leaving.current || start.current)return;
    start.current={y,type,time:performance.now()};
  }
  function pull(y){
    const data=start.current;
    if(!data || leaving.current)return;
    if(data.offset===undefined)data.offset=freeze();
    const value=Math.max(0,y-data.y+data.offset);
    sheet.current.style.transform='translate3d(0,'+value+'px,0)';
    shade.current.style.transitionDuration='0ms';
    shade.current.style.opacity=String(limit(1-value/sheet.current.offsetHeight,0,1));
  }
  function end(y,cancelled=false) {
    if(!start.current)return;
    const {y:origin,time,offset}=start.current;
    start.current=null;
    if(offset===undefined || leaving.current)return;
    const delta=y-origin;
    if(!cancelled && (delta>Math.min(105,sheet.current.offsetHeight*.22) || delta>38 && delta/(performance.now()-time)>.56)){
      exit();return;
    }
    shade.current.style.transitionDuration='220ms';
    shade.current.style.opacity='1';
    animate(freeze(),0,300);
  }
  useLayoutEffect(()=>{
    const node=dialog.current,body=sheet.current;
    // Обе панели рисуются над приложением. Смена высоты панелей браузера
    // во время жеста не должна влиять на начало и конец траектории.
    const layers=document.querySelectorAll('.sheet-layer');
    const underneath=layers[layers.length-2];
    const background=underneath || document.getElementById('root');
    background.inert=true;
    const viewport=window.visualViewport;
    let timer;
    function measure(){
      const height=viewport && viewport.scale===1 ? viewport.height : window.innerHeight;
      node.style.setProperty('--sheet-height',Math.round(height)+'px');
    }
    function settle(){
      clearTimeout(timer);
      timer=setTimeout(()=>{
        if(leaving.current)return;
        if(start.current || motion.current){settle();return;}
        node.classList.add('settled');
        measure();
      },120);
    }
    measure();
    window.addEventListener('resize',settle);
    viewport?.addEventListener('resize',settle);
    function keyboard(e){
      if(node.inert || e.defaultPrevented || leaving.current)return;
      if(e.key==='Escape'){e.preventDefault();exit();return;}
      if(e.key!=='Tab')return;
      const all=[...body.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),textarea:not([disabled]),select:not([disabled])')].filter(el=>el.getClientRects().length);
      const first=all[0],last=all[all.length-1];
      if(!first)return;
      if(e.shiftKey && (document.activeElement===first || document.activeElement===body)){
        e.preventDefault();last.focus({preventScroll:true});
      }else if(!e.shiftKey && document.activeElement===last){
        e.preventDefault();first.focus({preventScroll:true});
      }
    }
    window.addEventListener('keydown',keyboard);
    body.focus({preventScroll:true});
    if(!reduced) {
      body.style.transform=centered?'scale(0)':'translate3d(0,calc(100% + 16px),0)';
      shade.current.style.opacity='0';
    }
    if(!reduced)firstFrame.current=requestAnimationFrame(()=>{
      firstFrame.current=requestAnimationFrame(()=>{
        if(leaving.current || !body.isConnected)return;
        const height=body.offsetHeight;
        animate(height+16,0,height>550?490:400,undefined,true);
        shade.current.style.transitionDuration='0ms';
        const overlay=shade.current;
        const intro=overlay.animate([{opacity:0},{opacity:1}],{duration:centered?190:345,easing:'ease-out',fill:'both'});
        fade.current=intro;
        intro.onfinish=()=>{
          if(fade.current!==intro)return;
          overlay.style.opacity='1';intro.cancel();fade.current=null;
        };
      });
    });
    function touchStart(e) {
      if(e.target.closest('.sheet-layer')!==node || e.target.closest('button,a,input,textarea,select,.sheet-grip,.options') || e.touches.length!==1)return;
      if(body.querySelector('#side,.report,.studio,.tool-sheet')?.scrollTop<=0)begin(e.touches[0].clientY,'touch');
    }
    function touchMove(e){
      if(start.current?.type!=='touch' || e.target.closest('.sheet-layer')!==node)return;
      const dy=e.touches[0].clientY-start.current.y;
      if(e.touches.length!==1 || (dy<0 && start.current.offset===undefined)){end(0,true);return;}
      if(!e.cancelable)return;
      e.preventDefault();
      pull(e.touches[0].clientY);
    }
    const touchEnd=e=>{if(e.target.closest('.sheet-layer')===node && start.current?.type==='touch')end(e.changedTouches[0].clientY,e.type==='touchcancel');};
    body.addEventListener('touchstart',touchStart,{passive:true});
    body.addEventListener('touchmove',touchMove,{passive:false});
    body.addEventListener('touchend',touchEnd);
    body.addEventListener('touchcancel',touchEnd);
    return ()=>{
      cancelAnimationFrame(firstFrame.current);
      fade.current?.cancel();
      motion.current?.cancel();
      body.removeEventListener('touchstart',touchStart);
      body.removeEventListener('touchmove',touchMove);
      body.removeEventListener('touchend',touchEnd);
      body.removeEventListener('touchcancel',touchEnd);
      clearTimeout(timer);
      window.removeEventListener('keydown',keyboard);
      window.removeEventListener('resize',settle);
      viewport?.removeEventListener('resize',settle);
      background.inert=false;
    };
  },[]);
  return createPortal(<div ref={dialog} className="sheet-layer" role="dialog" aria-modal="true" aria-label={label}
    onClick={e=>{if(e.target===e.currentTarget || e.target===shade.current)exit();e.stopPropagation();}}>
    <div className="sheet-shade" aria-hidden="true" ref={shade}/>
    <div className="sheet-stage">
    <div ref={sheet} className="sheet-body" tabIndex={-1}>
      <div className="sheet-grip" aria-hidden="true" onPointerDown={e=>{
        if(!e.isPrimary || e.button!==0)return;
        e.currentTarget.setPointerCapture(e.pointerId);begin(e.clientY,'grip');
      }} onPointerMove={e=>{if(start.current?.type==='grip' && e.isPrimary)pull(e.clientY);}}
        onPointerUp={e=>end(e.clientY)} onPointerCancel={()=>end(0,true)}/>
      {children(()=>exit(),exit)}
    </div>
    </div>
  </div>,document.body);
}
function Complaint({sample,dismiss,submit}) {
  const [reason,setReason]=useState('');
  return <section className="report">
    <div className="report-heading"><h3>Что случилось?</h3>
      <RoundButton name="close" label="Закрыть жалобу" onClick={dismiss}/>
    </div>
    <fieldset aria-label="Причина жалобы">
      {reasons.map(text=>
        <label key={text}><input type="radio" name="reason" checked={reason===text} onChange={()=>setReason(text)}/>{text}</label>)}
    </fieldset>
    <p className="notice">{sample?'Пример скроется только в этом браузере.':'Жалоба попадёт в очередь. Дежурного модератора нет. Встреча скроется для вас.'}</p>
    <Action disabled={!reason} onClick={()=>submit(reason)}>{sample?'Скрыть пример':'Отправить и скрыть'}</Action>
  </section>;
}
function MeetingMenu({item,edit,remove,report,mobile,repeat,notify}) {
  const [step,setStep]=useState('');
  const root=useRef(),box=useRef(),keyboard=useRef(false);
  function dismiss(){
    setStep('');
    root.current?.querySelector('#more')?.focus({preventScroll:true});
  }
  useLayoutEffect(()=>{
    if(!step || mobile && step==='report')return;
    const menu=box.current;
    if(step==='menu' && menu.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches){
      menu.animate([
        {opacity:0,transform:'translateY(-16px) scale(.55)'},
        {opacity:1,transform:'translateY(1px) scale(1.018)',offset:.76},
        {opacity:1,transform:'translateY(0) scale(1)'}
      ],{duration:360,easing:'cubic-bezier(.2,.68,.3,1)'});
      [...menu.children].forEach((row,i)=>row.animate([
        {opacity:0,transform:'translateY(-7px)'},{opacity:1,transform:'translateY(0)'}
      ],{duration:200,delay:60+35*i,fill:'backwards',easing:'ease-out'}));
    }
    if(keyboard.current)box.current.querySelector('button,input')?.focus({preventScroll:true});
    const outside=e=>{if(!root.current.contains(e.target)){setStep('');}};
    const escape=e=>{
      if(e.key==='Escape'){
        e.stopPropagation();e.preventDefault();dismiss();
      }
    };
    document.addEventListener('pointerdown',outside);
    document.addEventListener('focusin',outside);
    document.addEventListener('keydown',escape,true);
    return ()=>{
      document.removeEventListener('pointerdown',outside);
      document.removeEventListener('focusin',outside);
      document.removeEventListener('keydown',escape,true);
    };
  },[step,mobile]);
  return <div ref={root} className="meeting-menu">
    <RoundButton id="more" size={24} name="menu-dots" className="glass" label="Действия со встречей"
      aria-expanded={!!step} aria-controls={step && !(step==='report' && mobile)?'meeting-options':undefined}
      onClick={e=>{keyboard.current=e.detail===0;step?dismiss():setStep('menu');}}/>
    {step==='report' && mobile ?
      <BottomSheet label="Жалоба на встречу" close={dismiss}>
        {(hide,exit)=><Complaint sample={item.sample} dismiss={hide} submit={reason=>exit(()=>report(item.id,reason))}/>}
      </BottomSheet> :
    step && <div id="meeting-options" ref={box} key={step} className={step==='menu'?'options action-menu':'options report-menu'} role="group" aria-label={step==='menu'?'Действия':'Жалоба на встречу'}>
      {step==='menu' ?
        <>
          {item.listed && <Button id="copy-card" family="neutral" size="s" className="flag-item" startIcon={icon('link-round',18)}
            onClick={()=>{
              dismiss();
              copyText(location.origin+location.pathname+'#meeting-'+item.id,staticDemo||board?'Ссылка скопирована':'Ссылка для этого компьютера скопирована',notify);
            }}>Скопировать ссылку</Button>}
          {!item.snapshot && <Button family="neutral" size="s" className="flag-item" startIcon={icon('repeat',18)}
            onClick={()=>{dismiss();repeat(item);}}>Повторить встречу</Button>}
          {item.mine && <Button family="neutral" size="s" className="flag-item" onClick={()=>{dismiss();edit(item);}}>Изменить встречу</Button>}
          {item.mine && <Button family="neutral" size="s" className="flag-item" onClick={()=>{dismiss();remove(item);}}>Удалить встречу</Button>}
          {item.listed && !item.mine && <Button family="neutral" size="s" className="flag-item" startIcon={icon('flag',18)}
            onClick={()=>setStep('report')}>Пожаловаться</Button>}
        </> :
        <Complaint sample={item.sample} dismiss={dismiss} submit={reason=>report(item.id,reason)}/>}
    </div>}
  </div>;
}
function timeLabel(timestamp) {
  const local=new Date(timestamp+9*3600000).toISOString();
  const date=local.slice(0,10),time=local.slice(11,16);
  return date===yakutskNow().slice(0,10)?time:time+' ('+date.slice(8,10)+'.'+date.slice(5,7)+')';
}
function Hero({item,mini=false,promoted}){
  const design=designOf(item),src=photoSource(item);
  const cover=<Cover item={item}/>;
  return <div className={'hero'+(mini?' mini':'')} data-design={design}>
    {src && design==='plain' && <div className="blur"><img key={src} alt="" src={src} onError={e=>{e.currentTarget.hidden=true;}}/></div>}
    {promoted ? <div className="hot-cover">
      <span aria-hidden="true">🔥</span>
      {cover}
      <span aria-hidden="true">✨</span>
    </div> : cover}
    <h2>{item.title}</h2>
    <div className="meta"><Time item={item} expanded/><span className="kind">{themes[item.theme]}</span></div>
  </div>;
}
function freePeriods(item,now,previous){
  const periods=offers(item,now);
  if(periods.length===1&&previous?.promotedHours===24&&activeUntil(previous,now))periods.push(24);
  return periods;
}
function Studio({item,initial,close,now,pay,apply,previous,busy,error}) {
  const [choice,setChoice]=useState(initial);
  const periods=freePeriods(item,now,previous);
  const offer=quote(item,choice,now);
  const {design,price}=offer;
  const hours=periods.includes(choice.hours)?choice.hours:0;
  const keep=hours&&previous?.promotedHours===hours&&activeUntil(previous,now);
  const until=keep?Math.min(keep,startsAt(item)):offer.until;
  const [feedPreview,showFeed]=useState(false);
  const preview={...item,design,theme:item.theme || detectTheme(item.title,item.description || '')};

  return <BottomSheet label="Выделить встречу" close={close} centered={!compact.matches}>
    {hide=><section className="studio">
      <div className="studio-head">
        <h3>{apply?'Оформление встречи':pay?'Выделить встречу':'Предпросмотр оформления'}</h3>
        <RoundButton label="Закрыть оформление" name="close" onClick={hide}/>
      </div>
      <div className="studio-preview">
        {item.listed && <div className="preview-tabs" role="group" aria-label="Предпросмотр">
          <button type="button" aria-pressed={!feedPreview} onClick={()=>showFeed(false)}>Встреча</button>
          <button type="button" aria-pressed={feedPreview} onClick={()=>showFeed(true)}>В ленте</button>
        </div>}
        <div className="preview-stage">
          {feedPreview ? <div className="row" data-promoted={until?true:undefined}>
            <CardFace item={item} promoted={!!until}/>
          </div> : <Hero item={preview} mini promoted={!!until}/>}
        </div>
      </div>
      <h4>Стиль карточки</h4>
      <div className="styles" role="group" aria-label="Оформление">
        {Object.entries(designs).map(([key,name])=>
          <button type="button" key={key} disabled={busy} aria-pressed={design===key}
            onClick={()=>{setChoice({...choice,design:key});showFeed(false);}}>
            <span data-design={key}>{key==='plain' && icon('minus',18)}</span>{name}
          </button>)}
      </div>
      {periods.length>0 && <>
        <h4>Продвижение в ленте</h4>
        <div className="plans" role="group" aria-label="Продвижение">
          {[0,...periods].map(period=>{
            const cost=pay&&quote(item,{design,hours:period},now).price;
            return <button key={period} type="button" disabled={busy} aria-pressed={hours===period}
              onClick={()=>{setChoice({design,hours:period,renew:!!period&&previous?.promotedHours===period&&!activeUntil(previous,now)});showFeed(true);}}>
              <span className="choice-dot">{hours===period && icon('check-circle',22)}</span>
              <span>{period?'В топе до '+period+' часов':design==='plain'?'Без продвижения':'Только оформление'}</span>
              {pay&&<strong>{cost?cost+' ₽':'Бесплатно'}</strong>}
            </button>;
          })}
        </div>
      </>}
      <p className="notice" aria-live="polite">{until
        ? (apply||pay?'Показ в топе до ':'Пример показа в ленте до ')+timeLabel(until)+'.'
        : !item.listed ? 'Закрытые встречи видны только автору.'
        : !periods.length ? 'Встреча уже началась. Продвижение недоступно.'
        : pay ? price?'Оформление действует до изменения встречи.':'Обычная публикация бесплатна.'
        : apply?'Оформление сохранится вместе со встречей.':'Здесь можно примерить оформление и посмотреть карточку в ленте.'}</p>
      <div className="studio-actions">
        {error&&<p role="alert" className="form-error">{error}</p>}
        {apply?<Action type="button" onClick={()=>{apply({design,hours,...(choice.renew&&{renew:true})});hide();}}>Применить</Action>:
          pay&&price>0?<Action type="button" disabled={busy} onClick={()=>pay({design,hours})}>
          {busy?'Проверяем заказ…':'Оплатить '+price+' ₽'}</Action>:
          <Action type="button" onClick={hide}>{pay?'Оставить без изменений':'Закрыть предпросмотр'}</Action>}
        {pay?<small>Тестовый режим · деньги не списываются.</small>:apply&&<small>{item.listed?'Оформление и продвижение бесплатны':'Оформление бесплатно'}</small>}
      </div>
    </section>}
  </BottomSheet>;
}

function ToolSheet({label,close,children}) {
  return <BottomSheet label={label} centered={!compact.matches} close={close}>
    {(hide,exit)=><section className="tool-sheet">
      <div className="studio-head">
        <h3>{label}</h3>
        <RoundButton label="Закрыть окно" name="close" onClick={hide}/>
      </div>
      {children(hide,exit)}
    </section>}
  </BottomSheet>;
}
function Story({item,close}) {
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
function brand(name) {
  const src=brandSource(name);
  if(!src)return icon(name==='Instagram'?'download':'link-round',22);
  return <img className="brand-icon" src={src} width="24" height="24" alt=""/>;
}
function MeetingActions({item,now,change,like}) {
  const group=groupTarget(item);
  const {id,liked,count}=interestStats(item,useContext(LikesContext));
  const past=ended(item,now);
  if((!item.listed || past) && !group)return null;
  return <div className="bar meeting-actions">
    {group && <Action id="open-group" aria-label={'Перейти в группу · '+group.name}
      title={item.sample?'Демо · Откроется '+group.name:group.name}
      startIcon={brand(group.name)} onClick={()=>window.open(group.url,'_blank','noopener,noreferrer')}>
      {item.sample?'Демо · открыть '+group.name:'Перейти в группу'}</Action>}
    {item.listed && !past && <Button family="neutral" size="l" fullWidth className="interest" aria-pressed={liked}
      startIcon={<span className="interest-heart">{icon('heart',22)}</span>} onClick={()=>item.sample?change('likes',id,liked?null:true):like(item)}>
      Я бы пошёл{count?' · '+count:''}</Button>}
  </div>;
}
const exampleMessage='Завтра в 19:00 играем в волейбол возле Триумфа';
function BotComposer({close,apply}){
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
function Promotion({item,now,reload}){
  const [open,show]=useState(false);
  const [busy,working]=useState(false);
  const [result,update]=useState(null);
  const [error,warn]=useState('');
  const mounted=useRef(false),running=useRef(false);
  const state=item.checkout==='applied'||item.checkout==='review'?item.checkout:
    result?.state||item.checkout;
  const active=state==='applied';
  const pending=state==='pending'||state==='creating';
  const review=state==='review';
  async function check(choice){
    if(running.current)return;
    running.current=true;
    working(true);warn('');
    try{
      const order=await api.promotion(item,choice);
      if(!mounted.current)return;
      if(order.state==='pending'&&order.url){
        const url=new URL(order.url);
        const local=previewBoard&&url.protocol==='http:'&&url.hostname==='localhost'&&url.pathname.startsWith('/sandbox/');
        if(!local&&url.origin!=='https://yoomoney.ru')throw Error('Проверьте адрес оплаты.');
        if(choice){location.assign(url.href);return;}
      }
      update(order);
      show(false);
      if(['applied','canceled','refunded'].includes(order.state))reload();
    }catch(e){if(mounted.current)warn(e.message);}
    finally{running.current=false;if(mounted.current)working(false);}
  }
  useEffect(()=>{
    mounted.current=true;
    if(['creating','pending'].includes(item.checkout))check();
    else if(item.checkout==='applied'||item.checkout==='review')update(null);
    return ()=>{mounted.current=false;};
  },[item.checkout]);
  const until=activeUntil(item,now);
  const label=active?(until?'В топе до '+timeLabel(until):item.promotedUntil?'Показ в топе завершён':'Оформление применено'):
    review?'Платёж требует проверки':pending?'Ожидаем оплату':'Выделить встречу';
  const subtitle=active?'Тестовая оплата подтверждена':review?'Выделение не включено. Повторно платить не нужно.':
    state==='canceled'?'Платёж отменён. Можно выбрать тариф заново.':
    state==='refunded'?'Тестовый платёж возвращён':
    pending?'Деньги не списываются':'Тестовая оплата · от 29 ₽';
  const content=<><span className="style-sample" data-design={active?designOf(item):'aurora'} aria-hidden="true">✦</span>
    <span>{label}<small>{subtitle}</small></span></>;
  return <>
    {active||review||pending?<div className="style-entry" role="status">{content}</div>:
      <button type="button" className="style-entry" aria-haspopup="dialog" disabled={busy}
        onClick={()=>{warn('');show(true);}}>{content}{icon('alt-arrow-right')}</button>}
    {pending && <div className="payment-actions">
      {result && (result.url||state==='creating') && <Action type="button" disabled={busy}
        onClick={()=>check({design:result.design,hours:result.hours})}>Продолжить оплату · {result.price} ₽</Action>}
      <button type="button" className="text-btn" disabled={busy} onClick={()=>check()}>{busy?'Проверяем…':'Проверить оплату'}</button>
    </div>}
    {error&&!open&&<p role="alert" className="form-error">{error}</p>}
    {open&&<Studio item={item} initial={{design:'aurora',hours:0}} now={now} close={()=>show(false)}
      pay={check} busy={busy} error={error}/>}
  </>;
}

function Detail({item,notify,like,now,change,reload}) {
  const [story,setStory]=useState(false);
  const notice=item.sample?'Пример · встреча и интерес вымышлены':item.snapshot?'Снимок приглашения · без связи с сервером':
    board?(!item.listed?'Закрытая встреча · только для вас':item.mine?'Ваша встреча':'Открытая встреча'):
    !item.listed?'Закрытая встреча · видна только в этой сессии':item.mine?'Ваша встреча · локальный сервер':'Локальная встреча';
  return <section id="detail">
    <Hero item={item} promoted={!!activeUntil(item,now)}/>
    <p className="detail-state">{notice}</p>
    {ended(item,now)?<p className="past">Встреча завершена</p>:
      item.listed && <Button family="neutral" size="l" className="story-entry" startIcon={brand('Instagram')}
        onClick={()=>setStory(true)}>Добавить в сторис</Button>}
    {story && item.listed && <Story item={item} close={()=>setStory(false)}/>}
    {testPayments&&board&&item.mine&&item.listed&&item.checkout&&<Promotion {...{item,now,reload}}/>}
    {item.mine&&activeUntil(item,now)>0&&!testPayments&&<p className="detail-state">В топе до {timeLabel(activeUntil(item,now))}</p>}
    {item.host && <Info name="user-rounded" title={item.host} caption="Организатор"/>}
    <Info name="map-point" title={item.place} caption="Место встречи">
      <RoundButton name="copy" className="copy-place" label="Скопировать место" size={16}
        onClick={()=>copyText(item.place,'Место скопировано',notify)}/>
    </Info>
    <div className="details">
      {item.description && <section><h3>Описание</h3><p>{item.description}</p></section>}

    </div>
    <MeetingActions {...{item,now,change,like}}/>
  </section>;
}

function ScheduleField({type,label,value,onChange,...props}) {
  const isDate=type==='date';
  return <div className={'float-field schedule-control'+(value?' filled':'')}>
    <input name={type} id={'event-'+type} type={type} required value={value}
      onClick={e=>{if(e.detail && e.currentTarget.showPicker)try{e.currentTarget.showPicker();}catch{}}}
      onChange={e=>onChange(e.target.value)} {...props}/>
    <label htmlFor={'event-'+type}>{label}</label>
    <span className="schedule-value" aria-hidden="true">{isDate?value.split('-').reverse().join('.'):value}</span>
  </div>;
}

function Editor({publish,now,hidden,seed={}}) {
  const [title,setTitle]=useState(seed.title||'');
  const [description,setDescription]=useState(seed.description||'');
  const [group,setGroup]=useState(seed.group||'');
  const [bot,showBot]=useState(false);
  const manual=useRef(new Set(seed.repeat||seed.original?['date','time','place']:[]));
  const [showStudio,setShowStudio]=useState(false);
  const free=!staticDemo&&!testPayments&&!api.moderator;
  const [choice,setChoice]=useState(()=>({
    design:designOf(seed.original||{}),
    hours:seed.original&&activeUntil(seed.original,now)?seed.original.promotedHours||0:0
  }));
  const formRef=useRef();
  const [placeName,setPlaceName] = useState(seed.place||'');
  const [listed,setListed] = useState(!!seed.listed);
  // null оставляет обложку на сервере, пустая строка удаляет её.
  const [photo,setPhoto] = useState(board&&seed.original?.photo?null:seed.image||'');
  const keepPhoto=photo===null;
  const [coverId,setCoverId]=useState(seed.coverId);
  const source=board?photo:photoSource({image:photo,coverId});
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const fileInput = useRef();
  const [next] = useState(()=>new Date(Date.parse(yakutskNow()+'Z')+7200000).toISOString());
  const [date,setDate]=useState(seed.date||next.slice(0,10));
  const [time,setTime]=useState(seed.time||next.slice(11,13)+':00');
  const draft={photo:keepPhoto?seed.original.photo:undefined,savedCover:keepPhoto?seed.original:undefined,
    description,coverId,theme:detectTheme(title,description),title:title.trim()||'Название встречи',image:photo,place:placeName.trim()||'Место встречи',listed,
    date:date||next.slice(0,10),time:time||next.slice(11,13)+':00'};

  const appearance={design:choice.design,...(choice.renew&&{renew:true}),hours:freePeriods(draft,now,seed.original).includes(choice.hours)?choice.hours:0};
  const styleLabel=[appearance.design!=='plain'&&designs[appearance.design],
    appearance.hours&&'Топ до '+appearance.hours+' ч'].filter(Boolean).join(' · ');

  function suggest(text){
    setTitle(text);
    const found=parseMessage(text);
    const free=key=>!manual.current.has(key);
    if(free('time'))setTime(found.time||next.slice(11,13)+':00');
    if(free('date'))setDate(found.date||next.slice(0,10));
    if(free('place'))setPlaceName(found.place||'');
  }
  function importMessage(message){
    showBot(false);
    setTitle(message.title);
    if(message.description)setDescription(message.description);
    if(message.group)setGroup(message.group);
    if(message.date)setDate(message.date);
    if(message.time)setTime(message.time);
    if(message.place)setPlaceName(message.place);
    manual.current=new Set(['date','time','place']);
    for(const f of formRef.current.elements)f.setCustomValidity('');
  }
  async function selectPhoto(e) {
    const file = e.target.files[0];
    if (staticDemo || !file) return;
    e.target.value = '';
    setBusy(true);
    setError('');
    if(file.size>12*1024*1024){setError('Выберите фото до 12 МБ.');setBusy(false);return;}
    try {setPhoto(await (board?api.thumbnail(file):resizePhoto(file)));setCoverId(undefined);}
    catch {setError('Не удалось открыть фото. Выберите JPEG, PNG, WebP или AVIF.');}
    finally {setBusy(false);}
  }
  async function create() {
    if (staticDemo || busy || !formRef.current) return;
    const form=formRef.current,fields=form.elements;
    const value = name=>fields[name].value.trim();
    const title = value('title'), place = value('place'), date = value('date'), time = value('time');
    const group = groupLink(value('group')), description = value('description');
    if (!title) fields.title.setCustomValidity('Укажите название встречи.');
    if (!place) fields.place.setCustomValidity('Укажите место встречи.');
    if (date+'T'+time <= yakutskNow()) fields.time.setCustomValidity('Выберите будущее время.');
    if (value('group').length>350) fields.group.setCustomValidity('Ссылка не должна превышать 350 знаков.');
    if (group===null) fields.group.setCustomValidity('Укажите ссылку на группу t.me или chat.whatsapp.com.');
    if (!form.reportValidity()) return;
    setBusy(true);
    setError('');
    try {
      await publish({title,date,time,place,group,listed,description,image:photo,coverId,host:value('host'),
        ...(free&&(styleLabel||seed.original?.design)&&{appearance})},seed.original);
    } catch(error) {
      setError(error.message);
    } finally {setBusy(false);}
  }
  return <form id="form" aria-busy={busy} hidden={hidden} ref={formRef} onSubmit={e=>{e.preventDefault();create();}} onInput={e=>{
    for (const field of e.currentTarget.elements) field.setCustomValidity('');
  }}>
    {!staticDemo && <input type="file" name="photo" ref={fileInput} hidden accept="image/jpeg,image/png,image/webp,image/avif" onChange={selectPhoto}/>}
    <div className="upload">
      {keepPhoto?<Cover item={seed.original}/>:source && <img src={source} alt="Предпросмотр фото"/>}
      {!staticDemo ? <Button family="neutral" size="s" className="glass" loading={busy}
        onClick={()=>fileInput.current.click()}>{keepPhoto||source ? 'Заменить фото' : 'Добавить фото'}</Button> : <small>Загрузка фото недоступна</small>}
      {(keepPhoto||source) && <RoundButton className="glass" name="close" label="Убрать фото" disabled={busy} onClick={()=>{setPhoto('');setCoverId(undefined)}}/>}
      {!keepPhoto && !source && title.trim() && <span className="auto-preview" aria-hidden="true">{symbol(draft)}</span>}
    </div>

    {board && <small>Фото 256 × 256. Загружайте только свои снимки. Планируйте на 90 дней вперёд. Управление останется в этом браузере ещё 14 дней после встречи.</small>}
    <fieldset>
      <div className="title-field">
        <FloatingField name="title" label="Что будем делать?" required maxLength={90}
          value={title} onChange={e=>suggest(e.target.value)}
          action={<button type="button" className="field-action" onClick={()=>showBot(true)}>Из Telegram</button>}/>
        {title.trim() && <small className="auto-theme">Категория · {themes[detectTheme(title,description)]}</small>}
      </div>
      <div className="pair">
        <ScheduleField label="Дата" type="date" value={date} min={yakutskNow().slice(0,10)} max={board?boardLastDate(Date.now()):'9999-12-31'}
          onChange={value=>{manual.current.add('date');setDate(value);}}/>
        <ScheduleField label="Время" type="time" value={time}
          onChange={value=>{manual.current.add('time');setTime(value);}}/>
      </div>
      <FloatingField name="place" label="Где встречаемся?" required maxLength={120}
        value={placeName} onChange={e=>{manual.current.add('place');setPlaceName(e.target.value);}}/>
      <FloatingField name="group" label="Ссылка на группу · необязательно" title="Telegram или WhatsApp" value={group} onChange={e=>setGroup(e.target.value)}
        inputMode="url" autoComplete="off" maxLength={350}/>
    </fieldset>
    <fieldset aria-labelledby="details-heading">
      <h3 id="details-heading" className="form-heading">Добавить подробности</h3>
      <FloatingField multiline name="description" label="Описание" value={description} onChange={e=>setDescription(e.target.value)} maxLength={1200}/>
      <FloatingField name="host" label="Организатор" defaultValue={seed.host||''} maxLength={50}/>
    </fieldset>
    <label className="toggle">
      <span>{staticDemo?'Предпросмотр в общей ленте':'Показать в общей ленте'}</span>
      <input name="listed" type="checkbox" role="switch" checked={listed} onChange={e=>{setListed(e.target.checked);}}/>
    </label>
    <small>{staticDemo?'Переключатель меняет только предпросмотр.':board?(listed?'Сведения о встрече увидят все посетители. Не публикуйте личные данные.':'Закрытая встреча видна только в этом браузере.'):listed?'Встреча появится в ленте на этом компьютере.':'Только для этой сессии. Доступ исчезнет после очистки cookie или через 30 дней с начала сессии.'} Время по Якутску.</small>
    <div className="bar create-actions">
      {error && <p className="form-error" role="alert">{error}</p>}
      {staticDemo && <small role="status">Демо без публикации. Введённые данные исчезнут при закрытии формы.</small>}
      <Action type="submit" disabled={busy||staticDemo}>{staticDemo?'Сохранение недоступно':busy?'Обработка…':seed.original?'Сохранить изменения':listed?'Опубликовать встречу':'Сохранить для себя'}</Action>
      <Action type="button" className="action highlight-action" aria-haspopup="dialog" disabled={busy}
        onClick={()=>setShowStudio(true)}>{free?styleLabel||'Оформить встречу':'Предпросмотр оформления'}</Action>
    </div>
    {bot && <BotComposer close={()=>showBot(false)} apply={importMessage}/>}
    {showStudio && <Studio item={draft} previous={seed.original} initial={appearance} apply={free?setChoice:null} now={now} close={()=>setShowStudio(false)}/>}
  </form>;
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
function ReviewQueue({reload}){
  const [rows,show]=useState(null);
  const [error,fail]=useState('');
  const [busy,wait]=useState(false);
  async function refresh(row,decision){
    wait(true);fail('');show(null);
    try{
      if(row){await api.decide(row,decision);reload();}
      const data=await api.queue();
      if(!document.hidden)show(data);
    }catch{fail('Не удалось проверить очередь. Обновите список жалоб.');}
    finally{wait(false);}
  }
  useEffect(()=>{
    const clear=()=>{if(document.hidden)show(null);};
    document.addEventListener('visibilitychange',clear);
    return ()=>document.removeEventListener('visibilitychange',clear);
  },[]);
  useEffect(()=>{
    if(!rows?.length)return;
    const timer=setTimeout(()=>show(null),60000);
    return ()=>clearTimeout(timer);
  },[rows]);
  return <section className="review">
    <Button family="neutral" size="s" disabled={busy} onClick={()=>refresh()}>Обновить жалобы</Button>
    {error && <p role="alert">{error}</p>}
    {rows && !rows.length && <p>Нет открытых жалоб</p>}
    {rows?.map(row=><div className="review-row" key={row.id}>
      <small>Жалоба №{row.id} · {row.reason}</small>
      {row.state==='current'?<>
        {row.photo && <Cover item={{id:row.meeting,version:row.version,photo:true,listed:true,theme:row.theme}}/>}
        <strong>{row.title}</strong>
        <p>{[row.place,row.description,row.host,row.group].filter(Boolean).join(' · ')}</p>
        <Button size="s" family="neutral" onClick={()=>refresh(row,'keep')}>Оставить</Button>
        <Button size="s" family="static" onClick={()=>refresh(row,'hide')}>Скрыть встречу</Button>
      </>:<Button size="s" family="neutral" onClick={()=>refresh(row,row.state)}>
        {row.state==='removed'?'Удалена · закрыть жалобу':'Версия изменилась · закрыть жалобу'}</Button>}
    </div>)}
  </section>;
}

function Access({restart}){
  const [message,show]=useState('');
  const [busy,wait]=useState(false);
  async function submit(event){
    event.preventDefault();
    const field=event.currentTarget.elements.invite;
    const code=field.value.trim();
    field.value='';
    if(busy)return;
    wait(true);
    try{
      await api.login(code,()=>restart(true));
      restart(false);
    }catch{show('Войти не удалось. Проверьте приглашение, срок и соединение.');wait(false);}
  }
  return <form className="mine" onSubmit={submit} autoComplete="off">
    <p>Вход для модератора</p>
    <small>Сессия действует до 15 минут или до перезагрузки страницы.</small>
    <FloatingField name="invite" type="password" label="Код приглашения" autoComplete="off" required maxLength={64}/>
    {message && <p role="alert">{message}</p>}
    <Action type="submit" disabled={busy}>{busy?'Проверка…':'Войти'}</Action>
  </form>;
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
  useEffect(()=>{
    const telegram=window.Telegram?.WebApp;
    if(telegram?.isVersionAtLeast?.('7.10')) telegram.setBottomBarColor?.('#000000');
  },[]);
  const [created,setCreated]=useState([]);
  const [status,setStatus]=useState(staticDemo?'':'Загрузка…');
  const watcher=useRef(null), generation=useRef(0);
  function reload(){watcher.current?.refresh();}
  useEffect(()=>{
    if(staticDemo)return;
    watcher.current=api.watch({
      onData(items){
        // Запоздалый список не должен вернуть старое фото после обновления по ID.
        setCreated(current=>{
          const known=new Map(current.map(item=>[item.id,item]));
          return items.map(item=>{
            const old=known.get(item.id);
            return old?.listed&&!old.mine&&!item.mine&&old.version>item.version?old:item;
          });
        });
        setStatus('');
      },
      onClear(offline){generation.current++;setCreated([]);setStatus(offline?'Нет сети. Ждём подключения.':'Загрузка…');},
      onError(error){setStatus(error.message);}
    });
    return ()=>watcher.current.stop();
  },[]);
  function accept(item,started){
    if(started!==generation.current)return reload();
    if(!watcher.current?.canShow())return;
    watcher.current.invalidate();
    setCreated(items=>items.some(i=>i.id===item.id)
      ?items.map(i=>i.id===item.id&&i.version<=item.version?item:i)
      :item.mine?[item,...items]:items);
    setStatus('');
  }
  const [prefs,setPrefs]=useState(()=>board?{likes:{},views:{}}:loadPrefs());
  const [community,setCommunity]=useState(()=>board?communities[0]:loadCommunity());
  function selectCommunity(place){
    close();
    if(community.id===place.id)return;
    setCommunity(place);reset();
    if(board)return;
    try{localStorage.setItem('tusovki-community',place.id);}catch{}
  }
  const [seed,setSeed]=useState(incomingDraft);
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
  function createMeeting(){
    if(choosing&&editing)return close();
    if(editing)return;
    setSeed(undefined);
    go('#create');
  }
  async function startEditor(item,editing){
    try {
      const image=board&&editing?'':await editableImage(item);
      const original=editing?item:undefined;
      const draft=editing?item:repeatDraft(item,Date.now());
      setSeed({...draft,image,original,repeat:!editing});
      go('#create');
    } catch {notify('Не удалось открыть фото встречи. Обновите страницу.');}
  }
  function repeat(item){return startEditor(item,false);}
  function edit(item){return startEditor(item,true);}
  const [hash,setHash] = useState(location.hash);
  const [mobile,setMobile] = useState(compact.matches);
  const [topic,setTopic] = useState('');
  const [query,setQuery] = useState('');
  const [toast,setToast] = useState('');
  const timer = useRef(), panel = useRef(), previous = useRef();
  const [reports,setReports]=useState(()=>{
    if(board)return {};
    try {const saved=JSON.parse(localStorage.getItem('svfu-reports'));return saved && typeof saved==='object'?saved:{};} catch {return {};}
  });
  const [now,tick]=useState(Date.now);
  useEffect(()=>{
    const update=()=>tick(Date.now());
    const timer=setInterval(update,10000);
    document.addEventListener('visibilitychange',update);
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',update);};
  },[]);
  const items = (board?created:[...created,...demoItems,...cityExamples]).filter(item=>!Object.hasOwn(reports,item.id));
  function leavePanel() {
    setToast('');
    history.replaceState({},'',location.href.split('#')[0]);
    setHash('');
    window.scrollTo(0,0);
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
        setCreated(list=>list.map(old=>old.id===detailId&&old.version<=item.version?item:old));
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
        generation.current++;
        watcher.current.invalidate();
        setCreated(list=>list.filter(item=>item.id!==detailId));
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
  const upcoming=items.filter(item=>item.listed && !(checking&&item.id===detailId) &&
    inCommunity(item,community.id) && !ended(item,now));
  useEffect(()=>{
    if(!active?.listed)return;
    const key=active.theme;
    setPrefs(state=>({...state,views:{...state.views,[key]:Math.min(6,(state.views[key]||0)+1)}}));
  },[active?.id]);
  const open = !!active || !!checking || editing || choosing || mine;
  const login=board&&api.moderation&&!api.signedIn&&(mine||editing);
  const panelTitle = login?'Модерация':checking?'Встреча':mine?'Мои встречи':choosing?'Выберите ленту':editing?(seed?.original?'Изменить встречу':seed?.repeat?'Повтор встречи':'Новая встреча'):active?.title;
  function notify(message,ms=2600) {
    clearTimeout(timer.current);
    setToast(message);
    timer.current = setTimeout(()=>setToast(''),ms);
  }
  function go(next) {
    if (hash===next) { if(panel.current)panel.current.scrollTop=0;return; }
    if (!open) previous.current = document.activeElement;
    const editor=next==='#communities' && editing ? editorHash : undefined;
    // По прямой ссылке за панелью может не быть ленты в истории браузера.
    const hasFeedEntry=!open || !!history.state?.panel;
    history[open?'replaceState':'pushState']({panel:hasFeedEntry,editor},'',next);
    setHash(next);
  }
  function close() {
    if(choosing && editing){go(editorHash);return;}
    if (history.state?.panel) history.back();
    else {
      history.replaceState({},'',location.href.split('#')[0]);
      setHash('');
    }
  }
  function reset() {
    setTopic('');setQuery('');
    window.scrollTo(0,0);
  }
  async function like(item) {
    const started=generation.current;
    try {accept(await api.interest(item,!item.liked),started);}
    catch(error){notify(error.message);reload();}
  }
  async function remove(item) {
    if(!window.confirm('Удалить встречу вместе с фото и отметками?'))return;
    try {
      await api.remove(item);
      watcher.current?.invalidate();
      setCreated(items=>items.filter(i=>i.id!==item.id));
      leavePanel();
      notify('Встреча удалена');
    } catch(error){notify(error.message);reload();}
  }
  async function publish(fields,original) {
    const started=generation.current;
    const item=await api.save({...fields,community:original?.community||community.id},original);
    accept(item,started);
    if(item.listed)reset();
    tick(Date.now());
    if(location.hash==='#create'||location.hash.startsWith('#draft='))go('#meeting-'+item.id);
    notify(original?'Изменения сохранены':item.listed?(board?'Встреча добавлена в общую ленту':'Опубликовано на локальном сервере'):'Встреча сохранена для вас');
  }
  useEffect(()=>{
    const resize = ()=>setMobile(compact.matches);
    const navigate = ()=>{
      if(location.hash.startsWith('#draft='))setSeed(incomingDraft());
      else if(location.hash==='#create')setSeed(undefined);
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
    if (!open || mobile) return;
    const escape = e=>{if(e.key==='Escape' && !document.querySelector('.sheet-layer')) close();};
    window.addEventListener('keydown',escape);
    return ()=>window.removeEventListener('keydown',escape);
  },[open,mobile,hash]);
  useLayoutEffect(()=>{
    if (open) {
      if(mobile)return;
      panel.current.scrollTop=0;
      panel.current.focus({preventScroll:true});
    } else {
      previous.current?.focus({preventScroll:true});
      previous.current=null;
      if (hash && hash!=='#map' && !status) notify('Встреча недоступна или удалена');
    }
  },[hash,mobile,open,status]);
  function content(dismiss,exit=after=>after()){
    return <aside id="side" ref={panel} tabIndex={-1} aria-label={panelTitle} role={mobile?undefined:"region"}>
      <div className="panel-controls">
        {active ? <MeetingMenu edit={edit} remove={remove} notify={notify} key={active.id} item={active} repeat={repeat} report={report} mobile={mobile}/>
          : <h2>{panelTitle}</h2>}
        <RoundButton name="close" className="glass" label="Закрыть" id="close" size={24} onClick={dismiss}/>
      </div>
      {login && <Access restart={restart}/>}
      {mine && !login && <section className="mine">
        {board?<><small>{api.moderator?'Вход модератора действует до 15 минут.':'Управляйте встречами в этом браузере до 14 дней после окончания последней встречи. При выходе или очистке данных сайта доступ пропадёт.'}</small>
          {api.signedIn && <Button family="neutral" size="s" onClick={logout}>Выйти</Button>}</>:<small>Созданные в этой сессии. Закрытые видны только вам.</small>}
        {board && <a href={new URL('../credits.html',import.meta.url).href}>Лицензии</a>}
        {board && api.moderator && <ReviewQueue reload={reload}/>}
        {status && <p role="alert">{status}</p>}
        {!status && !created.some(i=>i.mine) && <p>Здесь появятся ваши встречи.</p>}
        {created.filter(i=>i.mine).map(item=><div key={item.id}>
          <small>{item.listed?ended(item,now)?'Завершена':'В ленте':'Только для меня'} · {when(item,true)}</small>
          <Meeting item={item} go={go}/>
        </div>)}
      </section>}
      {choosing && <CommunityList current={community} select={place=>exit(()=>selectCommunity(place))}/>}
      {editing && !login && <Editor key={editorHash} hidden={choosing} publish={publish} seed={seed} now={now}/>}
      {checking && <section className="mine">
        <p role="status">{detailMessage||'Проверяем доступ…'}</p>
        {detailMessage && <Action type="button" onClick={()=>{explain('');detailWatch.current?.refresh();}}>Обновить встречу</Action>}
      </section>}
      {active && <Detail reload={reload} key={active.id+':'+active.version} change={change} item={active} notify={notify} like={like} now={now}/>}
    </aside>;
  }
  return <BoxUIProvider target="root" device="xs" radius="high" theme="light" iconStyle="bold">
    <LikesContext.Provider value={prefs.likes}>
    <div className={open?'layout split':'layout'}>
      <Feed status={status} reload={reload} createMeeting={createMeeting} now={now} preferences={prefs} community={community} choosing={choosing} toggleCommunity={()=>choosing?close():go('#communities')} items={upcoming} active={active} go={go} inert={open&&mobile} hiddenCount={Object.keys(reports).length} {...{query,setQuery,topic,setTopic,reset,restore}}/>
      <nav id="dock" inert={open&&mobile} aria-label="Основная навигация">
        {[['timeline','posts-carousel-vertical','Лента'],['create','add-circle','Создать']].map(([id,name,label])=>{
          const current=editing ? id==='create' : id==='timeline';
          return <Button key={id} id={id} family="static" size="s" className="nav-item"
            aria-label={id==='create'?'Создать встречу':label} aria-current={current?'page':undefined}
            onClick={()=>{
              if(id==='create')return createMeeting();
              if(open)return close();
              window.scrollTo({top:0,behavior:'smooth'});
            }}><span>{icon(name,24)}{label}</span></Button>;
        })}
      </nav>
      {open && (mobile ?
        <BottomSheet key={hash} label={panelTitle} close={close}>
          {(dismiss,exit)=><>{content(dismiss,exit)}{toast && <div id="toast" role="status">{toast}</div>}</>}
        </BottomSheet> : content(close))}
    </div>
    {toast && !(mobile && open) && <div id="toast" role="status">{toast}</div>}
    </LikesContext.Provider>
  </BoxUIProvider>;
}
createRoot(document.getElementById('root')).render(board?<Board/>:<App/>);
