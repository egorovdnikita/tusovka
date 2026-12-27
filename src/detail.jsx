import {Glyph} from './person.jsx';
import {api} from '../src/api.mjs';
import {createElement, useContext, useState, Button} from '../vendor/ui.js';
import {ended, interestStats} from '../src/experience.mjs';
import {activeUntil} from '../src/promotion.mjs';
import {groupTarget,when,themes} from '../src/meetings.mjs';
import {board, CategoryIcon, Action, copyText, timeLabel, brand} from './ui.jsx';
import {LikesContext, Hero} from './cards.jsx';
import {Story} from './sharing.jsx';
import {Promotion} from './checkout.jsx';

function MeetingActions({item,now,change,like,share}) {
  const group=item.scene?null:groupTarget(item);
  const {id,liked,count}=interestStats(item,useContext(LikesContext));
  const past=ended(item,now);
  if(!item.listed&&!group)return null;
  return <div className="bar meeting-actions">
    {group && <Action id="open-group" aria-label={'Перейти в группу · '+group.name}
      title={item.sample?'Демо · Откроется '+group.name:group.name}
      startIcon={brand(group.name)} onClick={()=>window.open(group.url,'_blank','noopener,noreferrer')}>
      {item.sample?'Демо · открыть '+group.name:'Перейти в группу'}</Action>}
    {item.listed&&!past&&<Button family="static" size="l" fullWidth className="interest" aria-pressed={liked}
      onClick={()=>item.sample?change('likes',id,liked?null:true):like(item)}>
      Я бы пошёл <span className="count"><Glyph name="check"/>{count}</span></Button>}
    {item.listed&&<Button family="neutral" size="l" fullWidth className="story-entry" onClick={share}>Поделиться</Button>}
  </div>;
}
export function Detail({item,notify,like,now,change,reload}) {
  const testPayments=api.promotionMode==='test';
  const [story,setStory]=useState(false);
  const notice=item.sample?'Пример · встреча и интерес вымышлены':item.snapshot?'Снимок приглашения · без связи с сервером':
    board?(!item.listed?'Закрытая встреча · только для вас':item.mine?'Ваша встреча':'Открытая встреча'):
    !item.listed?'Закрытая встреча · видна только в этой сессии':item.mine?'Ваша встреча · локальный сервер':'Локальная встреча';
  return <section id="detail">
    <Hero item={item} promoted={!!activeUntil(item,now)}/>
    <div className="topic-label"><CategoryIcon theme={item.theme}/>{themes[item.theme]}</div>
    <div className="event-info">
      <div><Glyph name="stopwatch"/><time dateTime={item.date+'T'+item.time+'+09:00'}>{when(item,false,now)}</time></div>
      <button type="button" aria-label={'Скопировать место · '+item.place} onClick={()=>copyText(item.place,'Место скопировано',notify)}>
        <Glyph name="map-point"/><Glyph name="arrow-right-up"/><span>{item.place}</span>
      </button>
    </div>
    <p className="detail-state">{notice}</p>
    {ended(item,now)&&<p className="past">Встреча завершена</p>}
    {story && item.listed && <Story item={item} close={()=>setStory(false)}/>}
    {testPayments&&board&&item.mine&&item.listed&&item.checkout&&<Promotion {...{item,now,reload}}/>}
    {item.mine&&activeUntil(item,now)>0&&!testPayments&&<p className="detail-state">В топе до {timeLabel(activeUntil(item,now))}</p>}
    <div className="details">
      {item.description && <section><h3>Описание</h3><p>{item.description}</p></section>}

    </div>
    <MeetingActions {...{item,now,change,like}} share={()=>setStory(true)}/>
  </section>;
}
