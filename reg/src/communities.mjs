import {schools} from './schools.mjs';
export {schools};
export const feeds=schools;
// Идентификаторы прежних лент оставлены только для чтения старых черновиков.
export const districts=['auto','gagarin','gubin','october','industry','saysar','stroitel','center']
  .map(id=>({id,section:'Районы'}));
export const communities=[...schools,{id:'all'},...districts];
export const findCommunity=id=>feeds.find(c=>c.id===id)||feeds[0];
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
