// Квадратные обложки и миниатюры аватаров. Формат пикселей BGR24, первая строка сверху.
// Заголовок BMP всегда составляется заново, размеры и смещения задаёт сервер.
export const side=256;
export const avatarSide=96;
const header=54;
export function bitmap(pixels,size=side){
  const length=size*size*3;
  if(!(pixels instanceof Uint8Array)||pixels.length!==length)throw Error('Размер обложки.');
  const bytes=new Uint8Array(header+length),v=new DataView(bytes.buffer);
  bytes.set([66,77]);
  for(const [at,value] of [[2,bytes.length],[10,header],[14,40],[18,size],[22,-size],[34,length]])
    v.setInt32(at,value,true);
  v.setUint16(26,1,true);
  v.setUint16(28,24,true);
  bytes.set(pixels,header);
  return bytes;
}
export function decodePixels(input,size=side){
  const length=size*size*3;
  if(typeof input!=='string'||input.length!==length*4/3||/[^A-Za-z0-9+/]/.test(input))
    throw Error('Нужны пиксели обложки.');
  const binary=atob(input),out=new Uint8Array(length);
  if(binary.length!==length)throw Error('Размер обложки.');
  for(let i=0;i<length;i++)out[i]=binary.charCodeAt(i);
  return bitmap(out,size);
}
export function photoData(blob){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(Error('Не удалось прочитать обложку.'));
    reader.readAsDataURL(blob);
  });
}
export async function thumbnail(file){
  if(!/^image\/(jpeg|png|webp|avif)$/.test(file.type)||!file.size||file.size>12*1024*1024)throw Error('Формат фото.');
  const image=await createImageBitmap(file);
  try{return photoData(new Blob([bitmap(squarePixels(image,side))],{type:'image/bmp'}));}
  finally{image.close();}
}

function squarePixels(image,size){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d',{alpha:false});
  ctx.fillStyle='#fff';ctx.fillRect(0,0,size,size);
  const box=Math.min(image.width,image.height);
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(image,(image.width-box)/2,(image.height-box)/2,box,box,0,0,size,size);
  const {data}=ctx.getImageData(0,0,size,size);
  const pixels=new Uint8Array(size*size*3);
  for(let i=0,j=0;i<pixels.length;i+=3,j+=4){
    pixels[i]=data[j+2];pixels[i+1]=data[j+1];pixels[i+2]=data[j];
  }
  return pixels;
}

export async function avatarPixels(photo){
  if(typeof photo!=='string'||!photo.startsWith('data:image/jpeg;base64,')||photo.length>180000)
    throw Error('Проверьте фото профиля.');
  const image=new Image();
  image.src=photo;
  await image.decode();
  return btoa(String.fromCharCode(...squarePixels(image,avatarSide)));
}

// Для уже загруженного файла используем видимость сохранённой версии.
export function coverSource(item){
  return item.photo&&item.savedCover ? item.savedCover : item;
}
