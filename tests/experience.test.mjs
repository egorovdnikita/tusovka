import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ended,timing,minute,hour,parseMessage,fromMessage,meetingSubmission,readInvitation,relevance,occurrence,interestStats} from '../src/experience.mjs';
import {startsAt,visibleInFeed} from '../src/promotion.mjs';
import {groupTarget} from '../src/meetings.mjs';
import {codeFor,storyURL} from '../src/story.mjs';

const event={id:'a',date:'2026-12-26',time:'19:00',listed:true,title:'Волейбол 🏐',place:'СК «Триумф»',theme:'sport'};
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
  assert.equal(parseMessage('в 25:99',now).time,undefined);
});
test('Переход через полночь по якутскому времени',()=>{
  const result=fromMessage('Через 30 минут у ГУКа',Date.parse('2026-12-31T23:45:00+09:00'));
  assert.equal(result.date,'2027-01-01');
  assert.equal(result.time,'00:15');
  assert.equal(result.place,'ГУК');
});
test('Новая встреча не наследует автора, интерес и продвижение из старых полей',()=>{
  const data=meetingSubmission({...event,author:{name:'Пример'},interest:5,design:'frost',promotedUntil:start});
  const {title,place,date,time}=event;
  assert.deepEqual(data,{title,place,date,time,listed:true,image:undefined,coverId:undefined});
});
test('Порядок встреч учитывает время, интерес и открытые темы',()=>{
  const b={...event,id:'b',time:'19:08',theme:'music'};
  assert.equal(relevance([event,b],now)[0],event);
  assert.equal(relevance([event,b],now,{views:{music:4}})[0],b);
  assert.equal(relevance([event,{...b,time:'19:00'}],now,{likes:{[occurrence({...b,time:'19:00'})]:true}})[0].id,'b');
});
test('QR открывает переносимое приглашение без фото, чата, имени и параметров страницы',()=>{
  const url=storyURL({...event,host:'Личное',group:'private',image:'secret'},'https://example.com/?user=123#meeting-a');
  assert.equal(url.startsWith('https://example.com/#invite='),true);
  const data=readInvitation(new URL(url).hash);
  assert.equal(data.place,event.place);
  assert.ok(!('point' in data));
  assert.equal(storyURL({...event,point:[129.7,62.02]},'https://example.com/'),url);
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

test('Явное время важнее числовой даты, сохраняем часы с точкой',()=>{
  for(const [text,expected] of [['12.01 в 18:30','18:30'],['05.02 к 16','16:00'],
    ['в 18.05','18:05'],['19.30','19:30'],['12.01',undefined]])
    assert.equal(parseMessage(text,now).time,expected,text);
});

test('Дата встречи по Якутску учитывает смену года и длину месяца',()=>{
  assert.equal(fromMessage('Прогулка 12.01 в 18:30',now).date,'2027-01-12');
  assert.equal(parseMessage('05.02.2028 в 16:00',now).date,'2028-02-05');
  assert.equal(parseMessage('26.12 в 18:00',now).date,'2026-12-26');
  assert.equal(parseMessage('31.02',now).date,undefined);
  assert.equal(parseMessage('в 18.05',now).date,'2026-12-26');
});

test('Лента · от начала 30 минут по Якутску, публикация и владелец не сдвигают границу',()=>{
  const meeting={...event,date:'2030-12-31',time:'23:50'};
  const deadline=Date.parse('2031-01-01T00:20:00+09:00');
  for(const created of [deadline-7*24*hour,deadline-31*minute]){
    for(const mine of [false,true]){
      const item={...meeting,created,mine};
      assert.equal(visibleInFeed(item,deadline-3*hour),true);
      assert.equal(visibleInFeed(item,deadline-30*minute),true);
      assert.equal(visibleInFeed(item,deadline-1),true);
      assert.equal(visibleInFeed(item,deadline),false);
      assert.equal(visibleInFeed(item,deadline+1),false);
      assert.equal(visibleInFeed({...item,listed:false},deadline-1),false);
      assert.equal(ended(item,deadline),false);
      assert.equal(visibleInFeed({...item,date:'2031-01-01',time:'00:05'},deadline),true);
    }
  }
});
