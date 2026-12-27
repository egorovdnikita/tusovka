import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ended,timing,minute,hour,parseMessage,fromMessage,repeatDraft,readInvitation,mapOrder,relevance,symbol,occurrence,interestStats} from '../src/experience.mjs';
import {applyChoice,startsAt} from '../src/promotion.mjs';
import {groupTarget} from '../src/meetings.mjs';
import {codeFor,storyURL} from '../src/story.mjs';

const event={id:'a',date:'2026-12-26',time:'19:00',listed:true,title:'Волейбол 🏐',place:'СК «Триумф»',theme:'sport',point:[129.7,62.02]};
const start=startsAt(event),now=start-2*hour;

test('Относительное время и граница двух часов',()=>{
  assert.equal(timing(event,now),'Сегодня, 19:00');
  assert.equal(timing(event,start-hour),'Через 1 час');
  assert.equal(timing(event,start-15*minute),'Через 15 мин');
  assert.equal(timing(event,start),'Идёт сейчас');
  assert.equal(ended(event,start+2*hour-1),false);
  assert.equal(ended(event,start+2*hour),true);
});
test('Разбор сообщения и выбор обложки',()=>{
  const parsed=parseMessage('Кто сегодня в 19:00 пойдёт играть в волейбол возле Триумфа?',now);
  assert.deepEqual(parsed,{date:event.date,time:event.time,place:event.place,theme:event.theme});
  assert.equal(symbol(event),'🏐');
  assert.equal(parseMessage('в 25:99',now).time,undefined);
});
test('Переход через полночь по якутскому времени',()=>{
  const result=fromMessage('Через 30 минут у ГУКа',Date.parse('2026-12-31T23:45:00+09:00'));
  assert.equal(result.date,'2027-01-01');
  assert.equal(result.time,'00:15');
  assert.equal(result.place,'ГУК');
});
test('Повтор сохраняет поля, новая дата без чужого продвижения',()=>{
  const repeat=repeatDraft({...event,design:'frost',promotedUntil:start,description:'Текст'},now);
  assert.equal(repeat.date,'2026-12-27');
  assert.equal(repeat.time,event.time);
  assert.equal(repeat.description,'Текст');
  assert.equal(repeat.promotedUntil,undefined);
  assert.equal(repeat.id,undefined);
});
test('Порядок близких встреч учитывает расстояние и открытые темы',()=>{
  const b={...event,id:'b',time:'19:08',point:[129.6,62.05],theme:'music'};
  assert.equal(relevance([event,b],now)[0],event);
  assert.equal(relevance([event,b],now,{views:{music:4}})[0],b);
  assert.equal(relevance([event,b],now,{position:b.point})[0],b);
  assert.equal(relevance([event,{...b,time:'19:00'}],now,{likes:{[occurrence({...b,time:'19:00'})]:true}})[0].id,'b');
});
test('В общей точке приоритет действует до окончания продвижения, оформление приоритета не даёт',()=>{
  const b={...event,id:'b',time:'19:15'};
  const top=applyChoice(b,{hours:6,design:'frost'},now);
  const styled=applyChoice(b,{hours:0,design:'frost'},now);
  assert.equal(mapOrder([event,top],now)[0],top);
  assert.equal(mapOrder([top,event],startsAt(b))[0],event);
  assert.equal(mapOrder([styled,event],now)[0],event);
});
test('QR открывает переносимое приглашение без фото, чата, имени и параметров страницы',()=>{
  const url=storyURL({...event,host:'Личное',group:'private',image:'secret'},'https://example.com/?user=123#meeting-a');
  assert.equal(url.startsWith('https://example.com/#invite='),true);
  const data=readInvitation(new URL(url).hash);
  assert.deepEqual(data.point,event.point);
  assert.equal(data.title,event.title);
  assert.equal(data.group,'');
  assert.equal(data.host,undefined);
  assert.equal(data.image,undefined);
  assert.ok(codeFor(url).getModuleCount()>20);
  assert.equal(readInvitation('#invite=broken'),undefined);
});
test('Кнопка группы выбирает логотип и переходит по ссылке организатора',()=>{
  const path='+'+'example_group';
  assert.deepEqual(groupTarget({group:'telegram.me/'+path}),{name:'Telegram',url:'https://t.me/'+path});
  const chat='chat.whatsapp.com/'+'example_group';
  assert.deepEqual(groupTarget({group:chat}),{name:'WhatsApp',url:'https://'+chat});
  assert.equal(groupTarget({group:'https://t.me.example.com/demo'}),null);
  assert.equal(groupTarget({group:''}),null);
});
test('Счётчик интереса общий для карточки и деталки, отметку можно снять',()=>{
  const sample={...event,id:'sample',sample:true,baseCount:1};
  const id=occurrence(sample);
  const likes={[id]:true};
  assert.equal(interestStats(sample).count,1);
  assert.deepEqual(interestStats(sample,likes),{id,liked:true,count:2});
  assert.equal(interestStats({...sample,date:'2030-01-01'},likes).count,1);
  delete likes[id];
  assert.equal(interestStats(sample,likes).count,1);
  assert.equal(interestStats(event).count,0);
  assert.equal(interestStats(event,{[occurrence(event)]:true}).count,1);
});
