import assert from 'node:assert/strict';
import {contactForm,telegramAccess,canViewTelegram} from '../src/contact-fields.mjs';
import {unlinkTelegram,shareTelegram,telegramFailure,telegramPrompt,approvalError,nextRequestAt,
  organizerAccess,contactFailure} from '../src/telegram-ui.mjs';

const now=Date.now(),expires=now+60000;
const saved=Object.freeze({telegram:'example_user',revision:'previous'});
const account={contactsEnabled:true,telegramAvailable:false,user:{id:'owner'},contacts:saved,expires};
assert.equal(telegramAccess(account),'unlink');
assert.equal(telegramAccess(account,true),null);
const pending=contactForm(saved,unlinkTelegram(true));
assert.equal(pending.telegram,'');
assert.deepEqual(pending.payload,{contactTelegram:'',contactRevision:'previous'});
assert.equal(saved.telegram,'example_user');
const undo=contactForm(saved,unlinkTelegram(false));
assert.equal(undo.changed,false);
assert.equal(undo.telegram,saved.telegram);
assert.equal(undo.payload,undefined);

// До проверки и отдельного согласия имя не отправляется вместе со встречей.
const on=shareTelegram(true);
assert.equal(contactForm({},{...on,confirmed:true},true).ready,false);
const binding={telegram:'example_user',proof:'a'.repeat(64),expires};
const draft={binding,...on};
assert.equal(contactForm({},draft,true).payload,undefined);
const shown={...draft,confirmed:true};
assert.equal(contactForm({},shown,true).payload.saveTelegram,false);
const saving={...shown,saveTelegram:true};
assert.equal(contactForm({},saving,true).needsEmail,true);
assert.equal(contactForm({},saving,true).payload,undefined);
const approved={...saving,approval:{proof:binding.proof,token:'b'.repeat(64)}};
assert.equal(contactForm({},approved,true).payload.saveTelegram,true);
const off={...approved,...shareTelegram(false)};
assert.equal(contactForm({},off,true).payload,undefined);
const again=contactForm({},{...off,...on},true);
assert.equal(again.telegram,binding.telegram);
assert.equal(again.ready,false);
assert.equal(again.payload,undefined);
assert.equal(contactForm({},{...approved,binding:{...binding,expires:now}},true).ready,false);

// Состояния общей формы бота из профиля и публикации.
assert.equal(telegramPrompt(null,false,'').title,'Подключить Telegram?');
assert.equal(telegramPrompt(true,false,'').hint,'Нажми «Старт» в боте и вернись с кодом.');
assert.equal(telegramPrompt(true,true,'00001').hint,'Введи 6 цифр из сообщения бота.');
assert.equal(telegramPrompt(true,true,'000012').hint,'Проверь код из сообщения бота.');
for(const [reason,canResume,title,illustration,action,resume=false] of [
  ['telegramCode',true,'Код не подошёл','📨','Ввести код',true],
  ['telegramCode',false,'Код устарел','⏳','Начать заново'],
  ['telegramExpired',true,'Код устарел','⏳','Начать заново'],
  ['telegramRequired',true,'Код устарел','⏳','Начать заново'],
  ['telegramMissing',true,'Нужно имя пользователя','👤','Повторить'],
  ['telegramTaken',true,'Telegram уже занят','🔒','Сменить аккаунт'],
  ['telegramUnavailable',false,'Бот недоступен','📡','Повторить'],
  ['telegramUnavailable',true,'Бот недоступен','📡','Ввести код',true]
]){
  const issue=telegramFailure(reason,canResume);
  assert.equal(telegramPrompt(true,true,'',issue).title,title);
  assert.equal(issue.action,action);
  assert.equal(issue.illustration,illustration);
  assert.equal(!!issue.resume,resume);
  assert.equal(telegramPrompt(issue.resume,issue.resume,'').title,resume?'Код из Telegram':'Подключить Telegram?');
}
assert.equal(telegramFailure('slowDown',true),null);
assert.equal(telegramFailure('telegramExpired',true).hint,'Начни проверку заново здесь и снова открой бота.');
assert.equal(approvalError({reason:'code',status:400}),'incorrect');
assert.equal(approvalError({reason:'expired',status:410}),'expired');
assert.equal(approvalError({reason:'wait',status:429}),'other');
assert.equal(nextRequestAt(60,now),now+60000);
assert.equal(nextRequestAt('17',now),now+17000);
assert.equal(nextRequestAt(0,now),0);

// Доступ открывается только участнику, обрывается по ближайшему из двух сроков.
const meeting={liked:true,canContact:true,author:{telegramVerified:true}};
assert.equal(canViewTelegram(account.user,meeting),true);
assert.equal(canViewTelegram(account.user,{...meeting,liked:false}),false);
assert.equal(canViewTelegram(account.user,{...meeting,canContact:false}),false);
assert.equal(canViewTelegram(null,meeting),false);
assert.equal(organizerAccess({...saved,expires},now).until,now+30000);
assert.equal(organizerAccess({...saved,expires:now+17},now).until,now+17);
assert.deepEqual(organizerAccess({...saved,expires:now},now),{state:'expired'});
for(const invalid of [null,{},saved,{telegram:'@error',expires},{telegram:saved.telegram,expires:Infinity}]){
  assert.deepEqual(organizerAccess(invalid,now),{state:'unavailable'});
}
for(const denied of [{status:403},{status:404},{code:'contactsChanged'}]){
  assert.deepEqual(contactFailure(denied),{state:'unavailable'});
}
assert.deepEqual(contactFailure({status:429,message:'Лимит'}),{state:'error',message:'Лимит'});
console.log('Telegram — отвязка, согласия, код бота и почты, доступ к контактам проверены');
