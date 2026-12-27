import {Avatar, Author, Glyph} from './person.jsx';
import {photoSource} from '../src/artwork.mjs';
import {api} from '../src/api.mjs';
import {createElement, Fragment, createContext, useContext, useEffect, useRef, useState} from '../vendor/ui.js';
import {timing, symbol, interestStats} from '../src/experience.mjs';
import {themes, when} from '../src/meetings.mjs';
import {board, designOf, icon} from './ui.jsx';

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
export function Cover({item}) {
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
export const LikesContext=createContext({});
export function CardFace({item,promoted}) {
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
export function Meeting({item,selected,go,top,own=false}) {
  const {liked,count}=interestStats(item,useContext(LikesContext));
  const hash='#meeting-'+item.id;
  return <article>
    <a className="event-row" data-promoted={top||undefined} href={hash} aria-current={selected||undefined}
      onClick={e=>{
        if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
        e.preventDefault();go(hash);
      }}>
      {!own&&(item.photo||item.image||item.design&&item.design!=='plain'
        ? <Cover item={item}/> : <Avatar person={item}/>)}
      <div className="event-content">
        <div className="event-top">
          {!own&&<Author person={item}/>}
          <span className="attendance" data-liked={liked||undefined}>
            {liked?'Я бы пошёл':count?'Хотят пойти':'Пока никого'}
            {count>0&&<><Glyph name="check" size={16}/>{count}</>}
          </span>
        </div>
        <h2>{top&&'🔥 '}{item.title}</h2>
        <div className="event-meta"><Time item={item}/><span>·</span><span>{item.shortPlace||item.place}</span></div>
      </div>
    </a>
  </article>;
}
export function Hero({item,mini=false,promoted}){
  const design=designOf(item),src=photoSource(item);
  const cover=item.scene==='stories'?<div className="cover mock-cover" role="img" aria-label="Кот на диване">🐈</div>:<Cover item={item}/>;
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
