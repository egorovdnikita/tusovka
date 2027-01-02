import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {existsSync,readFileSync} from 'node:fs';
import {transformSync} from 'esbuild';
import {meetingAuthor,publicationAuthor} from '../src/identity.js';

// У REG.RU свой компонент имени, а пиктограммы и React общие с основной сборкой.
const base=new URL('../src/',import.meta.url);
const hooks=registerHooks({
  resolve(specifier,context,next){
    if(context.parentURL?.startsWith(base.href)&&specifier.startsWith('.')&&!existsSync(new URL(specifier,context.parentURL)))
      return next(new URL(specifier,new URL('../../src/',import.meta.url)).href,context);
    return next(specifier,context);
  },
  load(url,context,next){
    if(url!==new URL('person.jsx',base).href)return next(url,context);
    const {code}=transformSync(readFileSync(new URL(url),'utf8'),{loader:'jsx',jsxFactory:'createElement'});
    return {shortCircuit:true,format:'module',source:code};
  }
});
const {Author,CheckMark,Glyph}=await import('../src/person.jsx');
const {mergeMembers}=await import('../src/event-model.mjs');
hooks.deregister();

function hasBadge(person){
  return Author({person}).props.children.some(child=>child?.type===Glyph&&child.props.name==='verified-check');
}
const person={id:'profile',publicId:'row-1',registered:true,name:'Автор',emoji:'🎉',telegram:'test_name',moderator:true};
const previous=mergeMembers([],[{...person,telegramVerified:true}]);
for(const value of [undefined,false,0,1,'true',true]){
  const author={...person,telegramVerified:value};
  const row=meetingAuthor({author},person);
  const [participant]=mergeMembers(previous,[author]);
  for(const shown of [author,row,participant])assert.equal(hasBadge(shown),value===true);
  for(const shown of [row,participant,publicationAuthor(author)]){
    assert.ok(!Object.hasOwn(shown,'telegram')&&!Object.hasOwn(shown,'id'));
  }
  assert.ok(!Object.hasOwn(publicationAuthor(author),'telegramVerified'));
}
const {Avatar}=await import('../src/person.jsx');
const plain=Avatar({person:{emoji:'🦊',statusEmoji:'⚡'}});
assert.equal(plain.props.children[0].props.children,'🦊');
assert.ok(!plain.props.children[1]);
const photo=Avatar({person:{emoji:'🦊',statusEmoji:'⚡',portrait:'fixture'}});
assert.equal(photo.props.children[1].props.children,'🦊');
assert.match(photo.props.className,/has-portrait/);
assert.doesNotMatch(plain.props.className,/has-portrait/);
assert.equal(CheckMark({variant:'interest'}).type,'svg');
console.log('Галочка только при подтверждённом Telegram у автора, в профиле и у участника — OK');
