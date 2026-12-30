import {FluentEmoji} from './fluent-emoji.jsx';
import {Avatar, Author, CheckMark} from './person.jsx';
import {photoSource} from '../src/artwork.mjs';
import {meetingAuthor} from './identity.js';
import {useBoardImage} from './board-image.js';
import {createElement, Fragment, createContext, useContext, useState, useRef, useLayoutEffect} from '../vendor/ui.js';
import {timing, interestStats} from '../src/experience.mjs';
import {when} from '../src/meetings.mjs';
import {board} from './ui.jsx';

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
    <img src={src} alt="" onError={()=>setFailed(src)}/>
  </div>;
}
function MeetingMeta({item}) {
  const now=Date.now(),label=timing(item,now),place=item.place||item.shortPlace;
  return <div className="event-meta">
    <time className={label==='Идёт сейчас'?'live-time':undefined} title={when(item,true,now)}
      dateTime={item.date+'T'+item.time+'+09:00'}>{label}</time>
    {place&&<><span aria-hidden="true"> · </span><span className="event-place" title={place}>{place}</span></>}
  </div>;
}
export const LikesContext=createContext({});
export function CardFace({item,top,own=false,viewer}){
  const {liked:joined,count}=interestStats(item,useContext(LikesContext));
  // В профиле над карточкой уже указано «Я иду». Здесь нужна общая статистика.
  const liked=!own&&joined;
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
        <h2>{top&&<><span role="img" aria-label="В топе"><FluentEmoji symbol="🔥"/></span>{' '}</>}{item.title}</h2>
        <MeetingMeta item={item}/>
      </div>
  </>;
}

export function Meeting({item,selected,pending,go,top,own=false,viewer}) {
  // Во время повторной проверки оставляем только высоту строки. Данные
  // карточки, включая аватар, убираем из DOM до разрешения сервера.
  const row=useRef();
  useLayoutEffect(()=>{
    const link=row.current;
    if(own||pending)return;
    const measure=new ResizeObserver(([entry])=>{
      link.style.setProperty('--row-height',entry.contentRect.height+'px');
    });
    measure.observe(link);
    return ()=>measure.disconnect();
  },[own,pending]);
  const hash='#meeting-'+item.id;
  return <article>
    <a ref={row} className="event-row" data-own={own||undefined} aria-busy={pending||undefined} href={pending?undefined:hash} aria-current={selected||undefined}
      onClick={e=>{
        if(pending||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
        e.preventDefault();go(hash);
      }}>
      {!pending&&<CardFace {...{item,top,own,viewer}}/>}
    </a>
  </article>;
}

export function ProfileMeetingList({title,items,go}){
  if(!items.length)return null;
  return <section className="profile-meetings">
    <h3>{title}</h3>
    {items.map(item=><div key={item.id} className="profile-event">
      <Meeting item={item} go={go} own/>
    </div>)}
  </section>;
}
