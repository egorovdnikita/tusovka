import {api} from '../src/api.mjs';
import {storyPhoto} from '../src/artwork.mjs';
import {drawStory,storyURL} from '../src/story.mjs';
import {shapes} from './symbols.js';
import {emojiTint} from './emoji-tint.js';
import locationLogo from './icons/location-logo.svg';

async function image(source){
  if(!source)return null;
  const img=new Image();
  const blob=source instanceof Blob;
  img.src=blob?URL.createObjectURL(source):source;
  try{await img.decode();return img;}
  finally{if(blob)URL.revokeObjectURL(img.src);}
}

function symbol(paths,color){
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24" color="'+color+'">'+paths+'</svg>';
  return image('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg));
}

// У меню и «Поделиться» один рендер. Из локального профиля и макетных
// фотографий ничего не переносим. У опубликованных фото проверяем версию.
export async function meetingPNG(item,canvas,signal){
  const url=storyURL(item,location.href);
  const remote=api.board&&!item.sample&&item.version;
  const author=item.sample?{name:item.host,emoji:item.emoji}:item.author;
  const category=document.querySelector('#detail .topic-label svg');
  const css=getComputedStyle(document.documentElement);
  const color=key=>css.getPropertyValue('--'+key).trim();
  const [cover,avatar,clock,pin,topic]=await Promise.all([
    remote&&item.photo?api.cover(item,signal).then(image):image(storyPhoto(item)),
    remote&&author&&item.hasAvatar?api.avatar(item,signal).then(image):null,
    symbol(shapes.stopwatch,color('hint')),image(locationLogo),
    category?symbol(category.innerHTML,getComputedStyle(category).color):null,
    document.fonts.load('700 24px "Inter Tight"',item.title+item.place)
  ]);
  signal.throwIfAborted();
  const blob=await drawStory(canvas,item,url,{cover,avatar,author,clock,pin,topic,
    background:color('page'),surface:color('surface'),ink:color('main'),muted:color('muted'),
    rounded:color('rounded'),tint:author?.emoji&&emojiTint(author.emoji)});
  return new File([blob],'tusovka-'+item.date+'-'+item.time.replace(':','')+'.png',{type:'image/png'});
}

export function savePNG(file){
  const link=document.createElement('a');
  link.href=URL.createObjectURL(file);
  link.download=file.name;
  document.body.append(link);
  try{link.click();}
  finally{
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),60000);
  }
}
