import assert from 'node:assert/strict';
import {normalizeEmail,supportedEmail,codeDigits,remainingTime} from '../src/email-address.js';

for(const domain of ['example.com','sub.example.ru','example.technology','ya.ru','mail.ru','gmail.com','example.org']){
  const email='test+alias@'+domain;
  assert.equal(normalizeEmail(' '+email.toUpperCase()+' '),email);
  assert.equal(supportedEmail(email.toUpperCase()),true);
}
for(const domain of ['b@example.com','maіl.ru','bK.ru','mail.ru\n','ya.ru,other@example.com','example',
  '.example.com','sample..org','-leading.org','trailing-.org','example.1','a'.repeat(64)+'.com'])
  assert.equal(supportedEmail('test@'+domain),false);
for(const text of ['test..name@example.com','@example.com','a'.repeat(65)+'@example.com',null])
  assert.equal(supportedEmail(text),false);
assert.equal(codeDigits(' 01 23-45 '),'012345');
assert.equal(codeDigits('Код 12345678'),'123456');
assert.equal(codeDigits('0x3'),'03');
assert.equal(remainingTime(48),'00:48');
assert.equal(remainingTime(60),'01:00');
assert.equal(remainingTime(0),'00:00');
console.log('Проверены почта без списка доменов, формат адреса, вставка шести цифр и таймер');

const {meetingIssue,creationWarning,selectedTheme}=await import('../../src/meeting-form.mjs');
const {publicationDraft,rememberPublication,restorePublication}=await import('../../src/publication.js');
const time=Date.parse('2026-12-28T15:00:00Z'); // В Якутске уже 29 декабря.
const fields={title:'Настолки',place:'Клуб',date:'2026-12-29',time:'00:01',community:'city',theme:'music',image:''};
assert.equal(meetingIssue(fields,'review',time),undefined);
assert.equal(meetingIssue({...fields,title:' '},'review',time),'title');
assert.equal(meetingIssue({...fields,place:''},'place',time),'place');
assert.equal(meetingIssue({...fields,time:'00:00'},'schedule',time),'time');
assert.equal(meetingIssue({...fields,date:'2027-03-29'},'review',time),undefined);
assert.equal(meetingIssue({...fields,date:'2027-03-30'},'review',time),'date');
assert.equal(meetingIssue({...fields,date:'2027-02-29'},'review',time),'date');
assert.equal(meetingIssue({...fields,time:'25:40'},'review',time),'time');
assert.equal(meetingIssue({...fields,place:'а'.repeat(121)},'review',time),'fields');
assert.equal(creationWarning('conflict').message,'Опубликована другая версия');
assert.equal(creationWarning('not-a-server-message').message,'Не удалось опубликовать');
assert.equal(selectedTheme(fields.title),'games');
assert.equal(selectedTheme(fields.title,fields.theme),'music');
assert.equal(selectedTheme(fields.title,'__proto__'),'games');
const {places}=await import('../src/places.mjs');
const {districts,schools,inCommunity}=await import('../src/communities.mjs');
const {formatPlace,matchPlace,suggestPlaces,placement,restoredChoices,choicesForPlace,mapSearch}=await import('../src/location.mjs');
assert.equal(new Set(places.map(p=>p.id)).size,places.length);
assert.deepEqual(new Set(places.map(p=>p.district)),new Set(districts.map(d=>d.id)));
assert.deepEqual(new Set(places.map(p=>p.community).filter(Boolean)),new Set(schools.map(c=>c.id)));
for(const point of places){
  const place=formatPlace(point);
  assert.ok(place.length<=120);
  assert.equal(matchPlace(place),point);
  const feeds=placement(place);
  assert.deepEqual(feeds,{district:point.district,community:point.community||'all'});
  const map=new URL(mapSearch(place));
  assert.equal(map.origin,'https://yandex.ru');
  assert.equal(map.searchParams.get('text'),'Якутск, '+point.address);
}
const guk=suggestPlaces('гук')[0],campus={district:'october',community:'svfu'};
assert.equal(guk.id,'svfu-guk');
assert.equal(suggestPlaces('Общага 6б')[0].id,'svfu-6b');
assert.equal(suggestPlaces('теплый дом')[0].id,'library-home');
assert.equal(suggestPlaces('проспект Ленина 5')[0].id,'ypk');
assert.equal(suggestPlaces('','agatu')[0].id,'agatu');
assert.equal(suggestPlaces('несуществующее место').length,0);
assert.equal(suggestPlaces('🌲').length,0);
assert.equal(suggestPlaces('СК «Триумф»')[0].id,'triumph');
assert.equal(matchPlace('г. Якутск, ул. Кулаковского, 42'),undefined);
assert.deepEqual(placement('г. Якутск, ул. Кулаковского, д. 42'),campus);
assert.deepEqual(placement('пр-т Ленина 5'),{district:'center',community:'ypk'});
assert.deepEqual(placement('Ойунского 27/2'),campus);
for(const raw of ['ГУК','Кулаковского 4','Орджоникидзе 4 г','Орджоникидзе, 4 Д','Ойунского 27','Кулаковского 42, квартира 11','']){
  assert.deepEqual(placement(raw),{district:null,community:'all'});
  assert.equal(mapSearch(raw),null);
}
const overrides={district:'auto',community:'all'};
assert.deepEqual(placement(formatPlace(guk),overrides),overrides);
assert.deepEqual(choicesForPlace(formatPlace(guk),'Кулаковского, 42',overrides),overrides);
assert.deepEqual(choicesForPlace(formatPlace(guk),'Лермонтова, 40',overrides),{});
assert.deepEqual(placement('Клуб',campus),campus);
assert.deepEqual(placement('Клуб',{district:'svfu',community:'gubin'}),{district:null,community:'all'});
assert.deepEqual(placement('Клуб',restoredChoices({draftId:'old',place:'Клуб',community:'gagarin'})),{district:'gagarin',community:'all'});
assert.equal(inCommunity({},'svfu'),false);
assert.equal(inCommunity({community:'gubin'},'gubin'),true);
assert.equal(inCommunity({community:'svfu'},'svfu'),true);
const board=[campus,{community:'ymk',district:'stroitel'}];
for(const [id,count] of [['all',2],['svfu',1],['october',1],['gubin',0]])
  assert.equal(board.filter(event=>inCommunity(event,id)).length,count);
console.log('Проверены адреса, одно здание с разными местами, карта, ручной выбор и фильтрация лент');
const guest=publicationDraft({...fields,place:formatPlace(guk),...campus});
const cache=new Map();
const old=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
try{
  Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{
    setItem:(key,value)=>cache.set(key,value),getItem:key=>cache.get(key)
  }});
  assert.ok(rememberPublication(guest));
  assert.deepEqual(restorePublication(),guest);
  assert.equal(restorePublication('someone-else'),undefined);
  assert.equal(restorePublication().theme,'music');
  assert.deepEqual(placement(guest.place,restoredChoices(restorePublication())),campus);
  const removed=publicationDraft({...guest,district:null,community:'all'});
  assert.ok(rememberPublication(removed));
  assert.deepEqual(placement(guest.place,restoredChoices(restorePublication())),{district:null,community:'all'});
  assert.equal(publicationDraft({...fields,district:'music'}).district,undefined);
  assert.equal(publicationDraft({...fields,theme:'constructor'}).theme,undefined);
  assert.equal(publicationDraft({...fields,theme:['music']}).theme,undefined);
}finally{
  if(old)Object.defineProperty(globalThis,'sessionStorage',old);
  else delete globalThis.sessionStorage;
}
console.log('Проверены шаги создания, время Якутска, лимит в 90 дней, категория и восстановление черновика');

const {profileNeedsCode,pendingChallenge,profileStep}=await import('../src/email-address.js');
const pending={pendingId:'temporary',expires:Date.now()+300000};
const signedIn={user:{id:'owner'},expires:Date.now()+604800000};
for(const step of ['view','intro','account','editCode']){
  assert.equal(profileStep(step,{}),'email');
  assert.equal(profileStep(step,pending),'intro');
}
assert.equal(profileStep('view',{checking:true}),'view');
assert.equal(profileStep('view',{error:'offline'}),'view');
assert.equal(profileStep('view',{},false),'view');
assert.equal(profileStep('intro',{expires:pending.expires}),'email');
assert.equal(profileStep('code',{}),'code');
assert.equal(profileStep('email',pending),'email');
assert.equal(profileStep('code',pending),'code');
for(const step of ['view','email','code','intro'])assert.equal(profileStep(step,signedIn),'view');
for(const step of ['account','editCode'])assert.equal(profileStep(step,signedIn),step);
console.log('Проверены вход, знакомство после кода, повторный вход и редактирование');
const original={name:'Гость Клуба',emoji:'🌙',photo:'old'};
assert.equal(profileNeedsCode(original,' Гость  Клуба ','🌙'),false);
assert.equal(profileNeedsCode({...original,photo:'changed'},'Гость Клуба','🌙'),false);
assert.equal(profileNeedsCode(original,'Друг Клуба','🌙'),true);
assert.equal(profileNeedsCode(original,'Гость Клуба','🌞'),true);
const edit={email:'author@example.com',editProfileId:'owner'};
const recent={...edit,id:'edit-code',until:70001};
assert.deepEqual(pendingChallenge(recent,edit,10001),{id:'edit-code',retryAfter:60});
assert.equal(pendingChallenge(recent,{email:edit.email},10001),null);
assert.equal(pendingChallenge(recent,{...edit,editProfileId:'other'},10001),null);
assert.equal(pendingChallenge(recent,{...edit,email:'other@example.com'},10001),null);
assert.equal(pendingChallenge(recent,edit,70001),null);
assert.equal(pendingChallenge({...recent,editProfileId:undefined},edit,10001),null);
console.log('Проверено разделение кодов входа и редактирования, владельцев и сроков повторного запроса');

const {photoStorageFeedback}=await import('../src/identity.js');
const stored={user:{id:'owner',syncedPhoto:true},ownerId:'owner',photo:'test-image',route:'profile',created:false};
const receipt=photoStorageFeedback(stored);
assert.equal(receipt.reviewPhoto,true);
assert.equal(receipt.warning,'Фото сохранено. Не удалось очистить прежнюю копию в браузере');
assert.equal(photoStorageFeedback({...stored,photo:''}).warning,'Профиль сохранён. Браузер не очистил настройки фото');
assert.equal(photoStorageFeedback({...stored,user:{id:'owner',syncedPhoto:false}}).warning,
  'Профиль сохранён. Не удалось записать фото в браузере');
for(const change of [{route:'verify'},{ownerId:'other'},{ownerId:undefined},{created:true}]){
  assert.equal(photoStorageFeedback({...stored,...change}).reviewPhoto,false);
}
console.log('Проверены уведомления после локального сбоя, отдельное редактирование, вход и новый профиль');

const {normalizePoint,pointLink,normalizeDirections}=await import('../../src/point.mjs');
const selectedPoint={lng:129.7234568,lat:62.1234562};
const roundedPoint={lat:62.123456,lng:129.723457};
assert.deepEqual(normalizePoint(selectedPoint),roundedPoint);
assert.deepEqual(normalizePoint({lat:62.0000005,lng:129.5000005}),{lat:62.000001,lng:129.500001});
for(const edge of [{lat:61.77,lng:129.38},{lat:62.275,lng:129.97}]){
  assert.deepEqual(normalizePoint(edge),edge);
}
assert.equal(pointLink(selectedPoint),'https://yandex.ru/maps/?ll=129.723457,62.123456&z=18&pt=129.723457,62.123456,pm2rdm');
for(const point of [undefined,null,0,false,'62,129.5',[62,129.5],{},Object.create(selectedPoint),
  {lat:62},{lng:129.5},{...selectedPoint,extra:'private'},{lat:'62',lng:129.5},{lat:62,lng:true},
  {lat:Infinity,lng:129.5},{lat:62,lng:NaN},{lat:61.7699999,lng:129.5},{lat:62.2750001,lng:129.5},
  {lat:62,lng:129.3799999},{lat:62,lng:129.9700001}]){
  assert.equal(normalizePoint(point),null);
  assert.equal(pointLink(point),null);
  assert.ok(!Object.hasOwn(publicationDraft({...fields,point}),'point'));
}
{
  const storage=new Map();
  const previous=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
  try{
    Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{
      setItem:(key,value)=>storage.set(key,value),getItem:key=>storage.get(key)
    }});
    const secretFields={entrance:' 2а  ',floor:'0',room:'  Кабинет № 2 '};
    const pinned=publicationDraft({...guest,...secretFields,point:selectedPoint},guest.draftId);
    const directions={entrance:'2а',floor:'0',room:'Кабинет № 2'};
    assert.deepEqual(pinned,{...guest,point:roundedPoint,...directions});
    assert.deepEqual(normalizeDirections({...secretFields,other:'не сохранять'}),directions);
    assert.deepEqual(publicationDraft({...guest,entrance:'',floor:'   ',room:' '},guest.draftId),guest);
    for(const [key,max] of Object.entries({entrance:12,floor:12,room:40})){
      const limit='Я'.repeat(max);
      assert.deepEqual(normalizeDirections({[key]:' '+limit+' '}),{[key]:limit});
      for(const bad of [0,null,false,[],{},limit+'Я','1\n2','3\u202e4']){
        assert.equal(normalizeDirections({[key]:bad}),null);
        assert.throws(()=>publicationDraft({...guest,[key]:bad}),{code:'fields'});
      }
    }
    assert.ok(rememberPublication(pinned));
    assert.deepEqual(restorePublication(),pinned);
    assert.equal(restorePublication('owner'),undefined);
    assert.ok(rememberPublication(restorePublication(),'owner'));
    assert.deepEqual(restorePublication('owner'),pinned);
    assert.ok(rememberPublication({...pinned,point:{lat:200,lng:1}}));
    assert.deepEqual(restorePublication(),{...guest,...directions});
  }finally{
    if(previous)Object.defineProperty(globalThis,'sessionStorage',previous);
    else delete globalThis.sessionStorage;
  }
}
console.log('Проверены координаты, границы карты, ссылка на метку и черновик до и после входа');
