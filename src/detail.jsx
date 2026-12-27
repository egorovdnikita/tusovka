import {api} from '../src/api.mjs';
import {createElement, useContext, useState, Button} from '../vendor/ui.js';
import {ended, interestStats} from '../src/experience.mjs';
import {activeUntil} from '../src/promotion.mjs';
import {groupTarget} from '../src/meetings.mjs';
import {board, icon, Action, RoundButton, copyText, Info, timeLabel, brand} from './ui.jsx';
import {LikesContext, Hero} from './cards.jsx';
import {Story} from './sharing.jsx';
import {Promotion} from './checkout.jsx';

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
export function Detail({item,notify,like,now,change,reload}) {
  const testPayments=api.promotionMode==='test';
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
