import {Avatar,Glyph} from './person.jsx';
import {staticDemo} from '../src/api.mjs';
import {createElement, useState, Fragment as ReactFragment, useLayoutEffect, useRef, Button} from '../vendor/ui.js';
import {communities} from '../src/communities.mjs';
import {relevance} from '../src/experience.mjs';
import {activeUntil, rankFeed} from '../src/promotion.mjs';
import {rankThemes, matches, themes} from '../src/meetings.mjs';
import {board, previewBoard, icon, CategoryIcon, Action} from './ui.jsx';
import {Meeting} from './cards.jsx';

function CommunityMark({place}) {
  return place.logo && !staticDemo
    ? <img className="place-mark" data-school={place.id} width="28" height="28" src={'assets/'+place.logo} alt=""/>
    : <span className="place-mark" data-school={place.id}>{icon(place.icon||'square-academic-cap',20)}</span>;
}

function CommunityTitle({current,open,toggle,profile,go,search,showSearch,mockOnly}) {
  return <div className="feed-title" data-length={current.name.length>9?'long':current.name.length>5?'medium':'short'}>
    <h1 className="sr-only">Тусовки</h1>
    <button type="button" className="select-community" title={current.name} aria-haspopup="dialog"
      aria-label={'Выбрать ленту. Сейчас '+current.name} aria-expanded={open} onClick={toggle}>
      <CommunityMark place={current}/><span>{current.name}</span><Glyph name="alt-arrow-down"/>
    </button>
    {mockOnly&&<span className="demo-flag">Демо</span>}
    <button className="show-search" type="button" aria-label="Поиск встреч" aria-expanded={search} onClick={()=>showSearch(!search)}>{icon('magnifier',20)}</button>
    <button className="profile-link" type="button" aria-label="Профиль" onClick={()=>go('#mine')}><Avatar person={profile}/></button>
  </div>;
}

export function CommunityList({current,select}) {
  return <div className="communities">
    {communities.map((place,i)=><ReactFragment key={place.id}>
      {place.section && communities[i-1]?.section!==place.section && <h3>{place.section}</h3>}
      <button type="button" aria-pressed={current.id===place.id} data-community={place.id}
        title={current.id===place.id&&!staticDemo?'Обновить ленту':undefined}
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
  const ids=items.some(i=>i.scene)?['','coffee','study','music','games','anime','photo','sport',...(items.some(i=>i.theme==='other')?['other']:[])]:rankThemes(items);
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
export function Feed({profile,status,reload,createMeeting,community,choosing,toggleCommunity,items,active,go,inert,query,setQuery,topic,setTopic,reset,hiddenCount,restore,now,preferences}) {
  const [search,showSearch]=useState(false);
  const results = items.filter(item=>matches(item,topic,query));
  const examples=results.filter(item=>item.scene);
  const real=rankFeed(relevance(results.filter(item=>!item.scene),now,preferences),now);
  return <main id="feed" inert={inert}>
    <header>
      <CommunityTitle current={community} mockOnly={!!examples.length&&!real.length} open={choosing} toggle={toggleCommunity} {...{go,profile,search}} showSearch={on=>{showSearch(on);if(!on)setQuery('');}}/>
      {search&&<div className="search">
        {icon('magnifier',22)}
        <input autoFocus id="query" type="search" placeholder="Поиск встреч" aria-label="Поиск встреч"
          maxLength={100} value={query} onChange={e=>setQuery(e.target.value)}
          onKeyDown={e=>{if(e.key==='Escape'){setQuery('');showSearch(false);}}}/>
      </div>}
      <CategoryStrip key={community.id} {...{items,topic,setTopic}}/>
      <div className="feed-status" hidden={!search&&!status&&!staticDemo} role="status">
        <span>{staticDemo?'Демо · встречи вымышлены':status || (board?previewBoard?'Проверка · локально':'Афиша Якутска':'Локальный сервер')}</span>
        {staticDemo && <a href={new URL('../credits.html',import.meta.url).href}>Лицензии</a>}
        {!staticDemo && status && status!=='Загрузка…' && <button type="button" onClick={reload}>Повторить</button>}
        {!staticDemo && !status && <button type="button" onClick={()=>go('#mine')}>Мои встречи</button>}
        {!staticDemo && !status && <button type="button" className="reload-feed" onClick={reload}>Обновить</button>}
      </div>
      <span className="sr-only" aria-live="polite">Найдено встреч · {results.length}</span>
    </header>
    <section id="list" aria-label="Публичные встречи">
      {real.map(item=><Meeting key={item.id} item={item} viewer={profile} top={!!activeUntil(item,now)} selected={active===item} go={go}/>)}
      {examples.length>0&&real.length>0&&<h2 className="mock-label">Примеры встреч</h2>}
      {examples.map(item=><Meeting key={item.id} item={item} selected={active===item} go={go}/>)}
    </section>
    {!!examples.length&&!real.length&&<p className="mock-label">Демо · встречи вымышлены</p>}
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
