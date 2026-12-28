import {emojiTint,mutedTint} from '../src/emoji-tint.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {emojiGroups,quickEmojis} from '../src/emoji-groups.js';
import {faces,guestEmoji,identity,meetingAuthor,publicationAuthor,validEmoji,phoneDigits,loadProfile,saveProfile,clearProfile} from '../src/identity.js';
import {matches} from '../src/meetings.mjs';
import {samples,presentExamples} from '../src/samples.js';
import {timing,interestStats} from '../src/experience.mjs';

test('Примеры живут отдельно от встреч сервера и сохраняют время при смене дня',()=>{
  const now=Date.parse('2026-12-31T23:50:00+09:00');
  const demo=samples(now),real=[{id:'real'}];
  assert.equal(new Set(demo.map(x=>x.id)).size,demo.length);
  assert.ok(demo.every(x=>x.sample&&x.id.startsWith('demo-')&&!x.mine&&!x.photo));
  assert.equal(timing(demo[1],now),'Идёт сейчас');
  assert.equal(timing(demo[2],now),'Через 21 мин');
  assert.equal(demo[2].date,'2027-01-01');
  assert.equal(interestStats(demo[0]).count,4);
  assert.equal(presentExamples(real,false,demo),real);
  assert.equal(presentExamples(real,true,demo).length,real.length+demo.length);
  assert.equal(real.length,1);
});

test('В ленте остаются только открытые встречи выбранной категории',()=>{
  const item={listed:true,theme:'study'};
  assert.equal(matches(item,''),true);
  assert.equal(matches(item,'study'),true);
  assert.equal(matches(item,'music'),false);
  assert.equal(matches({...item,listed:false},'study'),false);
});

test('Локальный профиль сохраняет только имя, эмодзи и фото',t=>{
  const saved=new Map();
  const old=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)
  }});
  t.after(()=>{if(old)Object.defineProperty(globalThis,'localStorage',old);else delete globalThis.localStorage;});
  assert.equal(loadProfile(),null);
  assert.equal(identity({name:'  '}),null);
  assert.throws(()=>saveProfile({name:''}));
  saveProfile({name:'  Пример  ',emoji:'🐙',photo:'https://example.com/a.jpg',phone:'ignored',code:'1234',verified:true});
  assert.deepEqual(loadProfile(),{name:'Пример',emoji:'🐙',photo:''});
  assert.doesNotMatch([...saved.values()][0],/phone|code|verified|example.com/);
  clearProfile();
  assert.equal(loadProfile(),null);
});

test('Ссылка на пример ведёт в демо, не превращая его в реальную встречу',async()=>{
  const {storyURL}=await import('../src/story.mjs');
  const [sample]=samples(Date.now());
  assert.equal(storyURL(sample,'https://example.com/#mine'),'https://example.com/#meeting-demo-stories');
  assert.throws(()=>storyURL({...sample,listed:false},'https://example.com/'));
});

test('Телефон принимает +7 и 8, лишние цифры не обрезаются до валидного номера',()=>{
  assert.equal(phoneDigits('+7 (000) 000-00-00'),'0000000000');
  assert.equal(phoneDigits('8 000 000 00 00'),'0000000000');
  assert.equal(phoneDigits('8абв000'),'8000');
  assert.equal(phoneDigits('90000000001'),'90000000001');
});

test('Один эмодзи сохраняется вместе с фото, произвольный текст не проходит',()=>{
  const photo='data:image/jpeg;base64,AA==';
  for(const emoji of ['😀','🐙','🛩️','👩🏽‍🚀','🇷🇺','🌙']){
    assert.equal(validEmoji(emoji),true);
    assert.deepEqual(identity({name:'Луна',photo,emoji}),{name:'Луна',photo,emoji});
  }
  for(const value of [null,'','42','🐙🐙','привет','<img>','😀x',{},'🐙'.repeat(40)])
    assert.equal(validEmoji(value),false);
});

test('Девять локальных примеров содержат полные адреса и не дают прав на встречи',()=>{
  const list=samples(Date.now());
  assert.equal(list.length,9);
  assert.deepEqual(list.slice(0,6).map(m=>m.scene),['stories','walk','coffee','guitar','fish','uno']);
  assert.ok(list.every(m=>m.sample&&!m.mine&&!m.group&&m.place.startsWith('Якутск, ')&&m.place.includes(' · ')));
  for(const [scene,address] of Object.entries({
    stories:'Каландаришвили, 17, блок Б',guitar:'Каландаришвили, 17, блок Б',walk:'Кулаковского, 42',
    coffee:'Кулаковского, 42',fish:'Ойунского, 27/2',uno:'Ойунского, 27/2',exam:'Ленина, 40',
    film:'Кулаковского, 42',photo:'Площадь Ленина'
  }))assert.ok(list.find(m=>m.scene===scene).place.includes(address));
});

test('Обложка никогда не становится аватаром, зритель не заменяет автора',()=>{
  const profile={name:'Зритель',photo:'data:image/jpeg;base64,AQID',emoji:'🍊'};
  const author={name:'Автор',emoji:'🐙'};
  for(const photo of ['',profile.photo,'/api/board/meeting/photo?v=2']){
    const item={id:'meeting',version:2,photo,image:photo};
    assert.equal(meetingAuthor(item,profile).photo,undefined);
    assert.equal(meetingAuthor({...item,mine:true},profile),profile);
    for(const mine of [false,true]){
      assert.deepEqual(meetingAuthor({...item,author,mine},profile),author);
      assert.deepEqual(meetingAuthor({...item,author,mine,hasAvatar:true},profile),
        {...author,avatarMeeting:'meeting',version:2});
    }
  }
});
test('Публикация не передаёт идентификатор, права, телефон или прежнее локальное фото',()=>{
  const user={name:'Автор',emoji:'🌙',photo:'data:image/jpeg;base64,AQID',id:'private',phone:'private',badge:true};
  assert.equal(publicationAuthor(null),undefined);
  assert.deepEqual(publicationAuthor(user),{name:'Автор',emoji:'🌙'});
  assert.deepEqual(publicationAuthor({...user,publicPhoto:true}),{name:'Автор',emoji:'🌙',photo:user.photo});
});

test('В каждой категории только целые эмодзи без повторов, включая быстрый ряд',()=>{
  const all=emojiGroups.flatMap(group=>group.items);
  assert.ok(emojiGroups.length>=9&&all.length>1200);
  assert.equal(new Set(all.map(value=>value.replaceAll('\uFE0F',''))).size,all.length);
  for(const value of all)assert.ok(validEmoji(value),value);
  for(const value of [...faces,'🐈‍⬛','👩‍🚀'])assert.ok(all.includes(value),value);
});
test('Случайный аватар гостя сохраняется при повторном открытии и создании локального профиля',async t=>{
  const storage=new Map(),old=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)
  }});
  t.after(()=>{if(old)Object.defineProperty(globalThis,'localStorage',old);else delete globalThis.localStorage;});
  const emoji=guestEmoji();
  assert.ok(faces.includes(emoji));
  assert.deepEqual([...storage.values()],[emoji]);
  const reopened=await import('../src/identity.js?reopen');
  assert.equal(reopened.guestEmoji(),emoji);
  assert.equal(saveProfile({name:'Гость'}).emoji,emoji);
  assert.equal(reopened.loadProfile().emoji,emoji);
  saveProfile({name:'Гость',emoji:'🛼'});
  assert.equal(reopened.loadProfile().emoji,'🛼');
});

test('Быстрый ряд оставляет аватар первым, перемешивает остальные и не портит каталог',()=>{
  const catalog=emojiGroups.flatMap(group=>group.items);
  const before=[...faces];
  for(const chosen of ['🐙','☀️','👩🏽‍🚀','🇷🇺']){
    const left=quickEmojis(chosen,()=>0),right=quickEmojis(chosen,()=>0.999);
    for(const row of [left,right]){
      assert.equal(row[0],chosen);
      assert.equal(row.length,48);
      assert.equal(new Set(row.map(face=>face.replaceAll('\ufe0f',''))).size,48);
      assert.ok(row.slice(1,9).every(face=>faces.includes(face)));
      assert.ok(row.every(validEmoji));
    }
    assert.notDeepEqual(left.slice(1,9),right.slice(1,9));
  }
  assert.deepEqual(faces,before);
  assert.deepEqual(emojiGroups.flatMap(group=>group.items),catalog);
});

test('Дополнительные оттенки сохраняются целыми и не создают дубли в сетке',()=>{
  const unique=new Set();
  for(const group of emojiGroups){
    for(const list of group.variants){
      assert.equal(new Set(list).size,list.length);
      for(const emoji of list){
        assert.ok(validEmoji(emoji));
        unique.add(emoji);
      }
    }
  }
  assert.ok(unique.size>=2000);
  assert.ok(unique.has('👋🏽')&&unique.has('👩🏿‍🚀'));
});
test('Подложка сохраняет выбранные оттенки, учитывает основной цвет и игнорирует прозрачные пиксели',()=>{
  assert.equal(emojiTint('🐙'),'#ffcfcf');
  assert.equal(emojiTint('😀'),'#f8e7c4');
  assert.equal(mutedTint([255,0,0,0,255,255,255,255,40,185,40,255]),'hsl(120 82% 90%)');
  assert.equal(mutedTint([0,0,255,255,190,20,20,60]),'hsl(240 82% 90%)');
  assert.equal(mutedTint([10,10,10,255]),mutedTint([]));
});

test('Добавление, замена и снятие фотографии сохраняют выбранный эмодзи автора',()=>{
  const name='Пример',emoji='🍊';
  const first='data:image/jpeg;base64,AQID',second='data:image/jpeg;base64,BAUG';
  let person=identity({name,emoji});
  for(const photo of [first,second,'']){
    person=identity({...person,photo});
    assert.deepEqual(person,{name,emoji,photo});
    const published=publicationAuthor({...person,publicPhoto:true});
    assert.deepEqual(published,{name,emoji,...(photo?{photo}:{})});
    const author=meetingAuthor({id:'test',version:2,author:{name,emoji},hasAvatar:!!photo});
    assert.equal(author.emoji,emoji);
    assert.equal(author.avatarMeeting,photo?'test':undefined);
  }
});
