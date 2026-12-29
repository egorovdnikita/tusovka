import {compileApp} from '../build.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {canAdvance,firstStage,stages} from '../src/creation.js';
import {fromMessage} from '../src/experience.mjs';

test('Автоподстановка из названия не пропускает место и дату',()=>{
  const draft=fromMessage('Завтра в 18:00 у ГУК',Date.parse('2026-12-28T08:00:00Z'));
  assert.ok(draft.place&&draft.time&&draft.date);
  assert.equal(firstStage({}),'title');
  assert.equal(firstStage(draft),'place');
  assert.deepEqual(stages,['title','place','schedule','review']);
  assert.equal(firstStage({...draft,original:{id:'stored'}}),'place');
  assert.equal(firstStage({...draft,repeat:true}),'place');
});

test('Стрелка появляется после заполнения текущего шага, дата и время нужны вместе',()=>{
  const draft={title:'Шахматы',place:'У входа',date:'2026-12-29',time:'15:30'};
  for(const stage of stages)assert.equal(canAdvance(stage,{...draft,title:'  '}),false);
  assert.ok(canAdvance('title',{title:draft.title}));
  assert.equal(canAdvance('place',{...draft,place:'  '}),false);
  assert.ok(canAdvance('place',{title:draft.title,place:draft.place}));
  for(const stage of ['schedule','review']){
    for(const field of ['date','time','place'])assert.equal(canAdvance(stage,{...draft,[field]:''}),false);
    assert.ok(canAdvance(stage,draft));
  }
});

test('Черновик восстанавливается с фото на последнем шаге без профиля, СМС и автоматического согласия',async t=>{
  const {publicationDraft,rememberPublication,restorePublication,forgetPublication}=await import('../src/publication.js');
  const entries=new Map();
  const old=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
  Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{
    getItem:k=>entries.get(k),setItem:(k,v)=>entries.set(k,v),removeItem:k=>entries.delete(k)
  }});
  t.after(()=>{if(old)Object.defineProperty(globalThis,'sessionStorage',old);else delete globalThis.sessionStorage;});
  const fields={title:'Тест',place:'У входа',date:'2027-01-01',time:'15:30',community:'agatu',
    image:'data:image/bmp;base64,VEVTVA==',listed:true};
  const draft=publicationDraft({...fields,author:{name:'Тест'},code:'123456',consent:true,phone:'тест',ticket:'тест'});
  assert.deepEqual(draft,{...fields,draftId:draft.draftId});
  assert.equal(rememberPublication(draft),true);
  assert.deepEqual(restorePublication(),draft);
  assert.equal(firstStage(restorePublication()),'review');
  const [key]=entries.keys();
  entries.set(key,JSON.stringify({...draft,listed:false}));
  assert.equal(restorePublication(),undefined);
  entries.set(key,'{');
  assert.equal(restorePublication(),undefined);
  forgetPublication();
  assert.equal(entries.size,0);
  rememberPublication(draft,'first');
  assert.equal(restorePublication('second'),undefined);
  assert.equal(restorePublication(null),undefined);
  assert.deepEqual(restorePublication('first'),draft);
  const guest=publicationDraft({...fields,title:'Гость'});
  rememberPublication(guest,null);
  forgetPublication('first');
  assert.deepEqual(restorePublication(null),guest);
  assert.equal(restorePublication('first'),undefined);
  forgetPublication(null);
  entries.set('tusovki.publication.v1',JSON.stringify(draft));
  assert.equal(restorePublication(null),undefined);
  assert.equal(restorePublication('second'),undefined);
  forgetPublication('second');
  assert.equal(entries.size,0);
});

test('Меню встречи в обеих сборках сохраняет ссылку и жалобу, форма только публикует',()=>{
  for(const review of [false,true]){
    const js=compileApp({review}).get('assets/app.js').toString();
    assert.doesNotMatch(js,/Повторить встречу|Повтор встречи|Изменить встречу|Удалить встречу|Сохранить изменения|repeatDraft/);
    for(const label of ['Опубликовать','Скопировать ссылку','Скачать картинку','Пожаловаться'])assert.ok(js.includes(label));
  }
});

test('Прямая ссылка на пропавшую встречу предупреждает один раз после успешной загрузки',async()=>{
  const {missingMeeting}=await import('../src/publication.js');
  const hash='#meeting-'+'0'.repeat(32);
  assert.equal(missingMeeting(hash,false,true,''),false);
  assert.equal(missingMeeting(hash,false,false,'Нет сети'),false);
  assert.equal(missingMeeting(hash,false,false,''),true);
  assert.equal(missingMeeting(hash,false,false,'',hash),false);
  assert.equal(missingMeeting(hash,true,false,''),false);
  assert.equal(missingMeeting('#mine',false,false,''),false);
});
