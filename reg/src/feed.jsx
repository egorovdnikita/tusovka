import {enabled as emailEnabled} from './email.jsx';
import {Avatar,Glyph} from './person.jsx';
import {Button,EmptyState} from './product.jsx';
import all from '../reg/marks/yakutia.svg';
import svfu from '../reg/marks/svfu.png';
import agatu from '../reg/marks/agatu.png';
import aguikki from '../reg/marks/aguikki.png';
import ypk from '../reg/marks/ypk.png';
import ymk from '../reg/marks/ymk.png';
import {createElement, Fragment, useLayoutEffect, useRef} from '../vendor/ui.js';
import {communities} from '../src/communities.mjs';
import {relevance} from '../src/experience.mjs';
import {activeUntil, rankFeed} from '../src/promotion.mjs';
import {matches, themes} from '../src/meetings.mjs';
import {CategoryIcon} from './ui.jsx';
import {Meeting} from './cards.jsx';

const marks={all,svfu,agatu,aguikki,ypk,ymk};
export function CommunityMark({place}) {
  return marks[place.id]?<img className="place-mark" data-school={place.id} src={marks[place.id]} alt=""/>:
    <span className="place-mark" data-school={place.id}><Glyph name={place.icon} size={24}/></span>;
}

function CommunityTitle({current,open,toggle,profile,go}) {
  return <div className="feed-title" data-length={current.name.length>9?'long':current.name.length>5?'medium':'short'}>
    <h1 className="sr-only">Тусовки</h1>
    <button type="button" className="select-community" title={current.name} aria-controls={open?"side":undefined}
      aria-label={'Выбрать ленту. Сейчас '+current.name} aria-expanded={open} onClick={toggle}>
      <CommunityMark place={current}/><span>{current.name}</span><Glyph name="alt-arrow-down"/>
    </button>
    <button className="profile-link" type="button" aria-label={profile?'Профиль':'Знакомство'}
      data-guest={!profile||undefined} onClick={()=>go('#mine')}>
      {profile?<Avatar person={profile}/>:<>
        <svg className="guest-ring" width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">
          <circle cx="20" cy="20" r="19.5" fill="none" stroke="currentColor" strokeDasharray="4 4"/>
        </svg>
        <Glyph name="add" size={24}/>
      </>}
    </button>
  </div>;
}

export function CommunityList({current,select}) {
  return <div className="communities">
    {communities.map((place,i)=><Fragment key={place.id}>
      {place.section && communities[i-1]?.section!==place.section && <h3>{place.section}</h3>}
      <button type="button" data-appearance="ghost" data-box-control="" aria-pressed={current.id===place.id} data-community={place.id}
        title={current.id===place.id?'Обновить ленту':undefined}
        onClick={()=>select(place)}>
        <CommunityMark place={place}/>
        <span>{place.name}{place.about && <small>{place.about}</small>}</span>
        {current.id===place.id && <Glyph name="check-circle" size={24}/>}
      </button>
    </Fragment>)}
  </div>;
}

export function FilterBar({items,topic,setTopic}) {
  const ref=useRef();
  const ids=['','coffee','study','music','games','anime','photo','sport',...(items.some(i=>i.theme==='other')?['other']:[])];
  const order=ids.join('|');
  useLayoutEffect(()=>{
    const el=ref.current;
    function wheel(e){
      if(e.ctrlKey||e.shiftKey||Math.abs(e.deltaX)>=Math.abs(e.deltaY)||!e.deltaY)return;
      const before=el.scrollLeft;
      el.scrollLeft+=e.deltaY*(e.deltaMode===1?16:1);
      if(el.scrollLeft!==before)e.preventDefault();
    }
    el.addEventListener('wheel',wheel,{passive:false});
    return ()=>el.removeEventListener('wheel',wheel);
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
export function EventList({items,now,profile,active,go}){
  return <section id="list" aria-label="Публичные встречи">
    {items.map(item=><Meeting key={item.id} item={item} viewer={profile} top={!!activeUntil(item,now)}
      selected={active?.id===item.id} go={go}/>)}
  </section>;
}

export function Feed({account,profile,status,community,choosing,toggleCommunity,items,active,go,inert,topic,setTopic,hiddenCount,restore,now,preferences}) {
  const results=rankFeed(relevance(items.filter(item=>matches(item,topic)),now,preferences),now);
  return <main id="feed" inert={inert}>
    <header>
      <CommunityTitle current={community} open={choosing} toggle={toggleCommunity} go={go} profile={emailEnabled?account:profile}/>
      <FilterBar key={community.id} {...{items,topic,setTopic}}/>
      <span className="sr-only" aria-live="polite">Найдено встреч · {results.length}</span>
    </header>
    {results.length?<EventList items={results} {...{now,profile,active,go}}/>:
      !status&&(topic?<EmptyState emoji="🔎" title="Встреч не нашлось" caption="Попробуй другую категорию или посмотри все встречи."/>:
        <EmptyState emoji="📭" title="Пока нет встреч" caption="Создай первую встречу или выбери другую ленту."/>)}
    {hiddenCount>0&&<button type="button" className="text-btn" onClick={()=>restore()}>Вернуть скрытые встречи · {hiddenCount}</button>}
    <footer className="legal-note feed-documents">
      <a href="/requisites.html">Правила и документы</a>
      <a href="/requisites.html#complaints">Сообщить о нарушении</a>
      <a href="/requisites.html#recommendations">На информационном ресурсе применяются рекомендательные технологии</a>
    </footer>
  </main>;
}
