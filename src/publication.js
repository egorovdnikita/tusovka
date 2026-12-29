import {themes} from '../src/meetings.mjs';
import {communities} from '../src/communities.mjs';
import {normalizePoint,normalizeDirections} from './point.js';

// Только явно отправленный новый черновик, отдельно от старых встреч и данных входа.
// Старый черновик v1 не содержал владельца. Его нельзя выдавать следующему посетителю.
const key=owner=>'tusovki.publication.v2.'+(owner||'guest');
export function publicationDraft(fields,draftId=crypto.randomUUID()){
  const {title,place,date,time,community,district,image,theme}=fields;
  const point=normalizePoint(fields.point);
  const directions=normalizeDirections(fields);
  if(!directions)throw Object.assign(Error('Проверь данные встречи.'),{code:'fields'});
  return {draftId,title,place,date,time,community,image:image||'',listed:true,
    ...(point?{point}:{}),...directions,
    // Восстановленная автоматическая привязка должна обновиться при смене адреса.
    ...(fields.autoSchool===true?{autoSchool:true}:{}),
    ...(district===null||communities.some(c=>c.id===district&&c.section==='Районы')?{district}:{}),
    ...(typeof theme==='string'&&Object.hasOwn(themes,theme)?{theme}:{})};
}
export function restorePublication(owner){
  try{
    const item=JSON.parse(sessionStorage.getItem(key(owner)));
    if(item?.listed!==true||typeof item.draftId!=='string'||!/^[a-f0-9-]{36}$/.test(item.draftId)||
       !['title','place','date','time','community','image'].every(k=>typeof item[k]==='string')||
       item.image&&!item.image.startsWith('data:image/bmp;base64,'))return;
    return publicationDraft(item,item.draftId);
  }catch{}
}
export function rememberPublication(draft,owner){
  try{sessionStorage.setItem(key(owner),JSON.stringify(draft));return true;}
  catch{return false;}
}
export function forgetPublication(owner){
  try{sessionStorage.removeItem(key(owner));sessionStorage.removeItem('tusovki.publication.v1');}catch{}
}

export function missingMeeting(hash,found,loading,error,warned){
  return hash.startsWith('#meeting-')&&!found&&!loading&&!error&&warned!==hash;
}
