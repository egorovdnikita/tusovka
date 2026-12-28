import {enabled as emailEnabled} from './email.jsx';
import {Avatar,Glyph} from './person.jsx';
import {staticDemo} from '../src/api.mjs';
import {createElement, Fragment as ReactFragment, useLayoutEffect, useRef, Button} from '../vendor/ui.js';
import {communities} from '../src/communities.mjs';
import {relevance} from '../src/experience.mjs';
import {activeUntil, rankFeed} from '../src/promotion.mjs';
import {rankThemes, matches, themes} from '../src/meetings.mjs';
import {board, icon, CategoryIcon, Action} from './ui.jsx';
import {Meeting} from './cards.jsx';

function CommunityMark({place}) {
  return place.logo && !staticDemo
    ? <img className="place-mark" data-school={place.id} width="28" height="28" src={'assets/'+place.logo} alt=""/>
    : <span className="place-mark" data-school={place.id}>{icon(place.icon||'square-academic-cap',20)}</span>;
}

function CommunityTitle({current,open,toggle,profile,go}) {
  return <div className="feed-title" data-length={current.name.length>9?'long':current.name.length>5?'medium':'short'}>
    <h1 className="sr-only">Тусовки</h1>
    <button type="button" className="select-community" title={current.name} aria-haspopup="dialog"
      aria-label={'Выбрать ленту. Сейчас '+current.name} aria-expanded={open} onClick={toggle}>
      <CommunityMark place={current}/><span>{current.name}</span><Glyph name="alt-arrow-down"/>
    </button>
    <button className="profile-link" type="button" aria-label={profile?'Профиль':'Знакомство'}
      data-guest={!profile||undefined} onClick={()=>go('#mine')}>
      {profile?<Avatar person={profile}/>:<Glyph name="add" size={24}/>}
    </button>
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
export function Feed({account,profile,status,reload,community,choosing,toggleCommunity,items,active,go,inert,topic,setTopic,reset,hiddenCount,restore,now,preferences}) {
  const results=items.filter(item=>matches(item,topic));
  const examples=results.filter(item=>item.scene);
  const real=rankFeed(relevance(results.filter(item=>!item.scene),now,preferences),now);
  return <main id="feed" inert={inert}>
    <header>
      <CommunityTitle current={community} open={choosing} toggle={toggleCommunity} go={go} profile={emailEnabled?account:profile}/>
      <CategoryStrip key={community.id} {...{items,topic,setTopic}}/>
      {status&&<div className="feed-status" role="status">
        <span>{status}</span>
        <button type="button" onClick={reload}>Повторить</button>
      </div>}
      <span className="sr-only" aria-live="polite">Найдено встреч · {results.length}</span>
    </header>
    <section id="list" aria-label="Публичные встречи">
      {real.map(item=><Meeting key={item.id} item={item} viewer={profile} top={!!activeUntil(item,now)} selected={active===item} go={go}/>)}
      {!import.meta.localPreview&&examples.length>0&&<p className="example-heading">Примеры</p>}
      {examples.map(item=><Meeting key={item.id} item={item} selected={active===item} go={go}/>)}
    </section>
    {board && !status && !items.length && !topic ? <section id="empty">
      <h2>Пока нет встреч</h2><p>Создайте первую встречу или выберите другую ленту.</p>
    </section> : !results.length && !status && <section id="empty">
      <h2>Встреч не нашлось</h2><p>Выберите другую категорию.</p>
      <Action onClick={reset}>Все категории</Action>
    </section>}
    {hiddenCount>0 && <button type="button" className="text-btn" onClick={restore}>Вернуть скрытые встречи · {hiddenCount}</button>}
    <footer className="legal-note feed-documents">
      <a href="/requisites.html">Правила и документы</a>
      <a href="/requisites.html#complaints">Сообщить о нарушении</a>
      <a href="/requisites.html#recommendations">На информационном ресурсе применяются рекомендательные технологии</a>
    </footer>
  </main>;
}
