import {enabled as emailEnabled} from './email.jsx';
import {Avatar,Glyph} from './person.jsx';
import {Button,EmptyState} from './product.jsx';
import {createElement, Fragment, useLayoutEffect, useRef, useState} from '../vendor/ui.js';
import {feeds} from '../src/communities.mjs';
import {relevance} from '../src/experience.mjs';
import {activeUntil, rankFeed} from '../src/promotion.mjs';
import {matches, themes} from '../src/meetings.mjs';
import {CategoryIcon,RoundButton} from './ui.jsx';
import {Meeting} from './cards.jsx';
import {choiceIndex,choiceOffset} from './layout.mjs';

export function DesktopNav({profile,section,navigate,inert,children}){
  return <nav className="desktop-nav" aria-label="Основная навигация" inert={inert}>
    <button type="button" className="desktop-brand" aria-label="Тусовка — к ленте" onClick={()=>navigate('')}>
      <span className="feed-brand" aria-hidden="true"/>
    </button>
    <button type="button" className="desktop-item" aria-current={section===''?'page':undefined} onClick={()=>navigate('')}>
      <Glyph name="widget" size={24}/>Лента
    </button>
    <button type="button" className="desktop-item" aria-current={section==='#mine'?'page':undefined}
      onClick={()=>navigate('#mine')} aria-haspopup={profile?undefined:'dialog'}>
      {profile?<Avatar person={profile}/>:<Glyph name="user-rounded" size={24}/>}
      {profile?'Профиль':'Войти'}
    </button>
    {children}
    <a className="desktop-rules" href="/requisites.html" target="_blank" rel="noopener noreferrer">
      Правила и документы<Glyph name="arrow-right-up" size={16}/>
    </a>
  </nav>;
}

function CommunityTitle({current,open,toggle,profile,go,mobile}) {
  return <div className="feed-title" data-length={current.name.length>9?'long':current.name.length>5?'medium':'short'}>
    {mobile?<h1 className="feed-brand"><span className="sr-only">Тусовка</span></h1>:<h1>Лента</h1>}
    <button type="button" className="select-community" title={current.name} aria-controls={open?"side":undefined}
      aria-label={'Выбрать ленту. Сейчас '+current.name} aria-expanded={open} onClick={toggle}>
      <span>{current.name}</span><Glyph name="alt-arrow-down"/>
    </button>
    {mobile&&<button className="profile-link" type="button" aria-label={profile?'Профиль':'Вход'}
      data-guest={!profile||undefined} onClick={()=>go('#mine')}>
      {profile?<Avatar person={profile}/>:<>
        <svg className="guest-ring" width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">
          <circle cx="20" cy="20" r="19.5" fill="none" stroke="currentColor" strokeDasharray="4 4"/>
        </svg>
        <Glyph name="add" size={24}/>
      </>}
    </button>}
  </div>;
}

function ChoiceChip({selected,family=selected?'static':'neutral',...props}) {
  return <Button size="xxs" className="chip" family={family} aria-pressed={selected} {...props}/>;
}

function SchoolRow({place,selected,profile,select}) {
  return <button type="button" data-appearance="ghost" data-box-control="" aria-pressed={selected}
    data-community={place.id} title={!profile&&selected?'Обновить ленту':undefined} onClick={()=>select(place)}>
    <span>{place.name}{place.about && <small>{place.about}</small>}</span>
    {selected && <Glyph name="check-circle" size={24}/>}
  </button>;
}

export function CommunityList({current,select,profile=false}) {
  const [section,setSection]=useState(current?.section||'Вузы');
  const tabs=useRef();
  function show(group){
    if(group===section)return;
    tabs.current.closest('.school-scroll,#side').scrollTop=0;
    setSection(group);
  }
  return <>
    <div className="school-tabs" role="group" aria-label="Тип учебного заведения" ref={tabs}>
      {['Вузы','Колледжи'].map(group=><ChoiceChip key={group} selected={section===group}
        onClick={()=>show(group)}>{group}</ChoiceChip>)}
    </div>
    <div key={section} className="communities">
      {feeds.filter(place=>place.section===section).map(place=>
        <SchoolRow key={place.id} place={place} selected={current?.id===place.id} profile={profile} select={select}/>)}
      {!profile&&<a className="recommendation-info" href="/requisites.html#recommendations" target="_blank" rel="noopener noreferrer">
        На информационном ресурсе применяются рекомендательные технологии
      </a>}
    </div>
  </>;
}

export function ChoiceRow({id,label,value,children}) {
  const ref=useRef();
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
  },[]);
  function scroll(delta){
    const bar=ref.current;
    const instant=matchMedia('(prefers-reduced-motion: reduce)').matches;
    bar.scrollBy({left:delta,behavior:instant?'instant':'smooth'});
  }
  function reveal(chip){
    const bar=ref.current;
    const padding=parseFloat(getComputedStyle(bar).scrollPaddingLeft);
    const dx=choiceOffset(chip.getBoundingClientRect(),bar.getBoundingClientRect(),padding);
    if(dx)scroll(dx);
  }
  function keyboard(event){
    if(event.altKey||event.ctrlKey||event.metaKey)return;
    const chips=[...ref.current.querySelectorAll('button:enabled')];
    const index=choiceIndex(event.key,chips.indexOf(event.target),chips.length);
    if(index===undefined)return;
    event.preventDefault();
    chips[index].focus({preventScroll:true});
  }
  function page(direction){
    const bar=ref.current;
    scroll(direction*Math.round(bar.clientWidth*.7));
  }
  useLayoutEffect(()=>{
    const bar=ref.current,chip=bar.querySelector('[aria-pressed=true]');
    if(!value)scroll(-bar.scrollLeft);
    else if(chip)reveal(chip);
  },[value]);
  return <div className="choice-rail">
    <div id={id} className="choice-row" role="group" aria-label={label} ref={ref}
      onKeyDown={keyboard} onFocus={e=>{if(e.target.matches('.chip:focus-visible'))reveal(e.target);}}>
      {children}
    </div>
    <RoundButton className="choice-prev" name="alt-arrow-left" label="Предыдущие категории" onClick={()=>page(-1)}/>
    <RoundButton className="choice-next" name="alt-arrow-right" label="Следующие категории" onClick={()=>page(1)}/>
  </div>;
}

export function FilterBar({items,topic,setTopic,disabled}) {
  const ids=[...(items?['']:[]),'coffee','study','music','games','anime','photo','sport',
    ...(!items||items.some(i=>i.theme==='other')?['other']:[])];
  return <ChoiceRow id={items?'filters':undefined} label={items?'Категории':'Категория встречи'} value={topic}>
    {ids.map(id=><ChoiceChip key={id} family="neutral" selected={topic===id}
      disabled={disabled} startIcon={id ? <CategoryIcon theme={id}/> : null}
      onClick={()=>setTopic(id)}>{themes[id] || 'Все'}</ChoiceChip>)}
  </ChoiceRow>;
}
export function EventList({items,now,profile,active,pendingId,go}){
  return <section id="list" aria-label="Публичные встречи">
    {items.map(item=><Meeting key={item.id} item={item} viewer={profile} top={!!activeUntil(item,now)}
      pending={pendingId===item.id} selected={active?.id===item.id} go={go}/>)}
  </section>;
}

export function Feed({account,profile,mobile,status,community,choosing,toggleCommunity,items,active,pendingId,go,inert,topic,setTopic,hiddenCount,restore,now,preferences}) {
  const results=rankFeed(relevance(items.filter(item=>matches(item,topic)),now,preferences),now);
  return <main id="feed" inert={inert}>
    <header>
      <CommunityTitle mobile={mobile} current={community} open={choosing} toggle={toggleCommunity} go={go} profile={emailEnabled?account:profile}/>
      <FilterBar key={community.id} {...{items,topic,setTopic}}/>
      <span className="sr-only" aria-live="polite">Найдено встреч · {results.length}</span>
    </header>
    {results.length?<EventList items={results} {...{now,profile,active,pendingId,go}}/>:
      !status&&(topic?<EmptyState emoji="🔎" title="Встреч не нашлось" caption="Попробуй другую категорию или посмотри все встречи."/>:
        <EmptyState emoji="📭" title="Пока нет встреч" caption="Создай первую встречу или выбери другую ленту."/>)}
    {hiddenCount>0&&<button type="button" className="text-btn" onClick={()=>restore()}>Вернуть скрытые встречи · {hiddenCount}</button>}
  </main>;
}
