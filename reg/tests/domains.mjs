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
const guest=publicationDraft(fields);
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
