import {Avatar, Author, CheckMark} from './person.jsx';
import {photoSource} from '../src/artwork.mjs';
import {meetingAuthor} from './identity.js';
import {useBoardImage} from './board-image.js';
import {createElement, Fragment, createContext, useContext, useState} from '../vendor/ui.js';
import {timing, interestStats} from '../src/experience.mjs';
import {themes, when} from '../src/meetings.mjs';
import {board, designOf} from './ui.jsx';

function BoardCover({item}){
  const {root,source,failed}=useBoardImage(item,'cover');
  if(source===null)return null;
  return <div className="cover" ref={root}>
    {source&&<img src={source} alt="" onError={failed}/>}
  </div>;
}
export function Cover({item}) {
  const src=board?item.image:photoSource(item);
  const [failed,setFailed]=useState(null);
  if(board && item.photo)return <BoardCover key={item.id+":"+item.version} item={item}/>;
  if(!src || failed===src)return null;
  return <div className="cover">
    <img src={src} alt="" onError={()=>setFailed(src)} className={item.sample?'sample-'+item.id:undefined}/>
  </div>;
}
function Time({item,expanded=false}) {
  const label=expanded?when(item,true):timing(item,Date.now());
  return <time className={label==='Идёт сейчас'?'live-time':undefined} title={when(item,true)}
    dateTime={item.date+'T'+item.time+'+09:00'}>{label}</time>;
}
export const LikesContext=createContext({});
export function CardFace({item,top,own=false,viewer}){
  const {liked,count}=interestStats(item,useContext(LikesContext));
  const author=meetingAuthor(item,viewer);
  return <>
      {!own&&<Avatar person={author}/>}
      <div className="event-content">
        <div className="event-top">
          {!own&&<Author person={author}/>}
          <span className="attendance" data-liked={liked||undefined}>
            {liked?'Я бы пошёл':count?'Хотят пойти':'Пока никого'}
            {count>0&&<><CheckMark variant="attendance"/>{count}</>}
          </span>
        </div>
        <h2>{top&&'🔥 '}{item.title}</h2>
        <div className="event-meta">
          <Time item={item}/><span>·</span><span className="event-place">{item.shortPlace||item.place}</span>
        </div>
      </div>
  </>;
}

export function Meeting({item,selected,go,top,own=false,viewer}) {
  const hash='#meeting-'+item.id;
  return <article>
    <a className="event-row" data-promoted={top||undefined} href={hash} aria-current={selected||undefined}
      onClick={e=>{
        if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
        e.preventDefault();go(hash);
      }}>
      <CardFace {...{item,top,own,viewer}}/>
    </a>
  </article>;
}
export function Hero({item,mini=false,promoted}){
  const design=designOf(item),src=photoSource(item);
  const mock=import.meta.localPreview && item.sample && item.scene==='stories';
  const cover=mock ? <div className="cover mock-cover" role="img" aria-label="Кот на диване"/> :
    (board?item.photo||item.image:src) ? <Cover item={item}/> : null;
  return <div className={'hero'+(mini?' mini':'')} data-design={design}>
    {src && design==='plain' && <div className="blur"><img key={src} alt="" src={src} onError={e=>{e.currentTarget.hidden=true;}}/></div>}
    {promoted && cover ? <div className="hot-cover">
      <span aria-hidden="true">🔥</span>
      {cover}
      <span aria-hidden="true">✨</span>
    </div> : cover}
    <h2>{item.title}</h2>
    <div className="meta"><Time item={item} expanded/><span className="kind">{themes[item.theme]}</span></div>
  </div>;
}
