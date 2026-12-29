// У старых публикаций индекс зависит от порядка этих восьми значков.
export const legacyFaces=['😀','🦊','🍊','⚽️','🛩️','💸','💖','🐙'];
// Для автоматического назначения используем нейтральные картинки.
export const faces=[...legacyFaces,...Array.from(
  '😃😄😁😎😊🤩🥳🤗🙂🤓🤠🤖👾😺😸🐶🐱🐻🐨🐼🐰🐹🐯🦁🐸🐵🐧🐦🐥🐣🦆🦉🦜🦋🐝🐞🐢🐬🐳🦭🐠🐡🐚🦔🦦🦝🦄🐲🐘🦒🦕🦖🐾'+
  '🌻🌸🌷🌹🌺🌼💐🌿🍀🌱🌵🌲🌴🍁🍃🍄🌍🌙🌞⭐🌟🌈✨💫🌊🪐🍎🍏🍐🍋🍌🍉🍇🍓🫐🍒🥝🍍🥭🥥🥑🌽🥕🍅🥐🥨🥞🧇🍕🍿🍣🍜🍦🍩🍪🎂🍰☕🧋'+
  '🎧🎸🎹🎤🎺🎻🥁🎼🎵🎨🎬📷🎮🎲🧩🧸🎈🎁🎉🎀🎯🏆🏀🏐🎾🏓🏒🛹🛼🚲🚀🛸🚁⛵🚂🚗🎡🎠🗻📚💡💎🪩💛💚💙💜🧡🤍'
)];
export const randomFace=()=>faces[Math.floor(Math.random()*faces.length)];
const guestKey='tusovki.guest.emoji.v1';
let temporaryFace;
export function guestEmoji(){
  try{
    const saved=localStorage.getItem(guestKey);
    if(faces.includes(saved))return saved;
    temporaryFace??=randomFace();
    localStorage.setItem(guestKey,temporaryFace);
  }catch{temporaryFace??=randomFace();}
  return temporaryFace;
}
// Одна последовательность Unicode, в том числе флаги, тона кожи и составные эмодзи.
let singleEmoji;
try{singleEmoji=new RegExp('^(?:\\p{RGI_Emoji})$','v');}
catch{singleEmoji=/^(?:\p{Extended_Pictographic}\uFE0F?|[0-9#*]\uFE0F\u20E3|\p{Regional_Indicator}{2})$/u;}
export function validEmoji(value){
  return typeof value==='string'&&value.length<=64&&(legacyFaces.includes(value)||singleEmoji.test(value));
}
// Поля встречи (включая photo) не являются полями профиля.
export function meetingAuthor(item,localProfile){
  if(item.sample)return {sample:true,scene:item.scene,host:item.host,emoji:item.emoji,badge:item.badge};
  if(item.author){
    const {name,emoji}=item.author;
    return {name,emoji,publicId:item.author.publicId,
      ...(item.author.telegramVerified===true?{telegramVerified:true}:{}),
      ...(item.hasAvatar?{avatarMeeting:item.id,version:item.version}:{})};
  }
  if(item.mine&&localProfile&&!item.host)return localProfile;
  return {host:item.host,emoji:item.emoji};
}

export function publicationAuthor(user){
  if(!user)return;
  const {name,emoji}=user;
  const approved=user.syncedPhoto&&user.publicPhoto&&user.photo&&user.photoRevision>0;
  return {name,emoji,...(approved?{photo:user.photo,photoRevision:user.photoRevision}:{})};
}
const key='tusovki.profile.v1';
export function identity(value){
  const name=typeof value?.name==='string'?value.name.trim().replace(/\s+/g,' ').slice(0,40):'';
  if(!name)return null;
  const emoji=validEmoji(value.emoji)?value.emoji:guestEmoji();
  const photo=typeof value.photo==='string'&&value.photo.length<=180000&&
    /^data:image\/jpeg;base64,[a-z\d+/]+=*$/i.test(value.photo)?value.photo:'';
  return {name,emoji,photo};
}
export function loadProfile(){
  try{return identity(JSON.parse(localStorage.getItem(key)));}catch{return null;}
}
export function saveProfile(value){
  const profile=identity(value);
  if(!profile)throw Error('Укажите имя.');
  try{localStorage.setItem(key,JSON.stringify(profile));}
  catch{throw Error('Браузер не сохранил профиль. Проверьте доступ к хранилищу.');}
  return profile;
}
export function clearProfile(){localStorage.removeItem(key);}
export async function avatarPhoto(file){
  if(!file||!/^image\/(png|jpeg|webp|avif)$/.test(file.type)||file.size>12*1024*1024)
    throw Error('Выберите фото JPG, PNG, WebP или AVIF до 12 МБ.');
  const image=await createImageBitmap(file);
  try{
    const side=Math.min(image.width,image.height);
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=256;
    canvas.getContext('2d').drawImage(image,(image.width-side)/2,(image.height-side)/2,side,side,0,0,256,256);
    return canvas.toDataURL('image/jpeg',.86);
  }finally{image.close();}
}

// Изменение профиля — единственная точка переноса прежнего локального снимка.
// Открытие страницы, вход и обновление сессии ничего не отправляют.
export function profilePhotoUpdate(original,photo,privacy,photoSelected=false){
  const photoRevision=original?.photoRevision??0;
  if(photo&&(photoSelected||!original?.syncedPhoto||photo!==original.photo)){
    return {syncPhoto:true,profilePhoto:photo,photoRevision,photoPrivacy:privacy,
      ...(photoSelected?{avatarConsent:'__AVATAR_VERSION__'}:{})};
  }
  if(!photo&&original?.syncedPhoto)return {syncPhoto:false,photoRevision};
  return {};
}

// Вызывается только после успешного ответа сервера и ошибки localStorage.
// Идентификатор нужен для проверки, что сохранён именно редактируемый профиль.
export function photoStorageFeedback({user,photo,route,created,ownerId}){
  let warning='Профиль сохранён. Браузер не очистил настройки фото';
  if(photo)warning=user.syncedPhoto
    ?'Фото сохранено. Не удалось очистить прежнюю копию в браузере'
    :'Профиль сохранён. Не удалось записать фото в браузере';
  const reviewPhoto=route==='profile'&&!created&&!!ownerId&&user.id===ownerId;
  return {warning,reviewPhoto};
}
