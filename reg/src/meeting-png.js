import {api} from './api.mjs';
import {meetingLink} from './event-model.mjs';
import {drawInvitation} from './event-poster.mjs';
import {emojiTint} from './emoji-tint.js';
import loveLetter from '../reg/fluent/love-letter.webp';

async function decode(blob){
  const img=new Image();
  img.src=URL.createObjectURL(blob);
  try{await img.decode();return img;}
  finally{URL.revokeObjectURL(img.src);}
}

// Один рендер для меню и сторис. Только публичная публикация, без доступа
// к локальному снимку профиля и закрытому фото из настроек пользователя.
export async function meetingPNG(item,canvas,signal){
  const url=meetingLink(item,location.href);
  const css=getComputedStyle(document.documentElement);
  const rounded=css.getPropertyValue('--rounded').trim()||'system-ui';
  const verified=css.getPropertyValue('--verified').trim()||'#4e93f8';
  const letter=new Image();
  letter.src=loveLetter;
  const [cover,avatar]=await Promise.all([
    item.photo?api.cover(item,signal).then(decode):null,
    item.hasAvatar?api.avatar(item,signal).then(decode):null,
    letter.decode(),document.fonts.load('700 24px '+rounded,item.title+item.place)
  ]);
  signal.throwIfAborted();
  drawInvitation(canvas,item,url,{cover,avatar,letter,rounded,verified,tint:emojiTint(item.author.emoji)});
  const blob=await new Promise((resolve,reject)=>canvas.toBlob(
    png=>png?resolve(png):reject(Error('PNG')),'image/png'));
  signal.throwIfAborted();
  return new File([blob],'tusovka-'+item.date+'-'+item.time.replace(':','')+'.png',{type:'image/png'});
}

export function savePNG(file){
  const link=document.createElement('a');
  if(!file||!('download' in link))throw Error('Скачивание недоступно');
  link.href=URL.createObjectURL(file);
  link.download=file.name;
  document.body.append(link);
  try{link.click();}
  finally{
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),60000);
  }
}
