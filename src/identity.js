export const faces=['😀','🦊','🍊','⚽️','🛩️','💸','💖','🐙'];
const key='tusovki.profile.v1';
export function identity(value){
  const name=typeof value?.name==='string'?value.name.trim().replace(/\s+/g,' ').slice(0,40):'';
  if(!name)return null;
  const emoji=faces.includes(value.emoji)?value.emoji:faces[0];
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

// Только для поля демо. Сохраняемый профиль не содержит телефон.
export function demoDigits(value){
  const digits=value.replace(/\D/g,'');
  return (digits.length===11&&/^[78]/.test(digits)?digits.slice(1):digits).slice(0,10);
}
