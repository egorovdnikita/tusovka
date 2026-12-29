import {schools} from './schools.mjs';
export {schools};
export const feeds=schools;
// Идентификаторы прежних лент оставлены только для чтения старых черновиков.
export const districts=['auto','gagarin','gubin','october','industry','saysar','stroitel','center']
  .map(id=>({id,section:'Районы'}));
export const communities=[...schools,{id:'all'},...districts];
export const schoolById=id=>feeds.find(c=>c.id===id);
export const findCommunity=id=>schoolById(id)||feeds[0];

// Для публикации нельзя подставлять открытую ленту или угадывать вуз по адресу.
export function publicationFeed(user){
  const school=schoolById(user?.school);
  if(!school)throw Object.assign(Error('Выбери вуз или колледж в профиле'),{code:'school'});
  return {community:school.id,district:null};
}
export function inCommunity(item,id) {
  return item.community===id&&feeds.some(feed=>feed.id===id);
}
export function loadCommunity(){
  try{
    const id=localStorage.getItem('tusovki-community');
    return findCommunity(id);
  }catch{return feeds[0];}
}

export const cityExamples=[];
