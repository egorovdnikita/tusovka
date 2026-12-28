// Только явно отправленный новый черновик, отдельно от старых встреч и данных входа.
const key='tusovki.publication.v1';
export function publicationDraft(fields,draftId=crypto.randomUUID()){
  const {title,place,date,time,community,image}=fields;
  return {draftId,title,place,date,time,community,image:image||'',listed:true};
}
export function restorePublication(){
  try{
    const item=JSON.parse(sessionStorage.getItem(key));
    if(item?.listed!==true||typeof item.draftId!=='string'||!/^[a-f0-9-]{36}$/.test(item.draftId)||
       !['title','place','date','time','community','image'].every(k=>typeof item[k]==='string')||
       item.image&&!item.image.startsWith('data:image/bmp;base64,'))return;
    return publicationDraft(item,item.draftId);
  }catch{}
}
export function rememberPublication(draft){
  try{sessionStorage.setItem(key,JSON.stringify(draft));return true;}
  catch{return false;}
}
export function forgetPublication(){
  try{sessionStorage.removeItem(key);}catch{}
}
