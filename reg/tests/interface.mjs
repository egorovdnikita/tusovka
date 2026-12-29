import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {menuIndex,noticePosition,scrollEdges,noticeTone} from '../src/layout.mjs';
const side={top:0,left:972,width:560,bottom:1080};
assert.deepEqual(noticePosition(side,null,null,1080),{center:1252,bottom:0,width:560});
assert.equal(noticePosition(side,{top:984},null,1080).bottom,96);
assert.equal(noticePosition(side,{top:984},{height:680,offsetTop:20},1080).bottom,380);
assert.equal(noticePosition(side,{top:610},{height:680,offsetTop:20},1080).bottom,470);
assert.equal(menuIndex('ArrowUp',0,3),2);
assert.equal(menuIndex('ArrowDown',2,3),0);
assert.equal(menuIndex('Home',1,3),0);
assert.equal(menuIndex('End',0,3),2);
assert.equal(menuIndex('Escape',0,3),undefined);
assert.equal(menuIndex('ArrowUp',0,0),undefined);
assert.deepEqual(scrollEdges(0,0),{before:false,after:false});
assert.deepEqual(scrollEdges(0,60),{before:false,after:true});
assert.deepEqual(scrollEdges(15,60),{before:true,after:true});
assert.deepEqual(scrollEdges(59.8,60),{before:true,after:false});
for(const [message,emoji,expected] of [
  ['Ссылка скопирована','🔗','success'],['Встреча недоступна','🔗','alert'],
  ['Место скопировано','📍','success'],['Укажи место встречи','📍','alert'],
  ['Встреча скрыта','🙈','success'],['Скрыто до перезагрузки','🙈','warning'],
  ['Встреча завершена','🏁','info'],['Условия изменились','📄','warning'],
  ['Проверяем вход…','⏳','info'],['Лимит писем исчерпан','⏳','alert'],
  ['Фото не загрузилось','📷','alert'],['Фото не сохранилось','📷','warning']
])assert.equal(noticeTone(message,emoji),expected,message);
const read=path=>readFileSync('reg/'+path,'utf8');
const css=['style','forms','events'].map(name=>read(name+'.css')).join('\n');
const vars=css+['primitives','theme','adaptive','controls'].map(name=>read('foundation/'+name+'.css')).join('\n');
const declared=new Set([...vars.matchAll(/(--[\w-]+)\s*:/g)].map(m=>m[1]));
for(const [,name] of css.matchAll(/var\((--[\w-]+)\)/g))assert.ok(declared.has(name),'Не найден токен '+name);
for(const file of ['app','product','sheets','person','profile','detail','meeting-menu','avatar-editor']){
  const text=read('src/'+file+'.jsx');
  assert.doesNotMatch(text,/onClick=\{\(\)=>alert\(/);
}
assert.match(css,/body:has\(\.sheet-layer\) \.notification/);
assert.match(css,/prefers-reduced-motion:reduce/);
assert.match(read('src/sheets.jsx'),/background.inert=true/);
assert.match(read('src/sheets.jsx'),/background.inert=false/);
assert.match(read('src/app.jsx'),/dark.addEventListener\('change',syncContrast\)/);
console.log('Проверены положения уведомлений, края прокрутки, клавиатурное меню, шторки и токены тем');
