// Одна квадратная обложка. Формат пикселей BGR24, первая строка сверху.
// Заголовок BMP всегда составляется заново, размеры и смещения задаёт сервер.
export const side=256;
const length=side*side*3;
const header=54;
export function bitmap(pixels){
  if(!(pixels instanceof Uint8Array)||pixels.length!==length)throw Error('Размер обложки.');
  const bytes=new Uint8Array(header+length),v=new DataView(bytes.buffer);
  bytes.set([66,77]);
  for(const [at,value] of [[2,bytes.length],[10,header],[14,40],[18,side],[22,-side],[34,length]])
    v.setInt32(at,value,true);
  v.setUint16(26,1,true);
  v.setUint16(28,24,true);
  bytes.set(pixels,header);
  return bytes;
}
export function decodePixels(input){
  if(typeof input!=='string'||input.length!==length*4/3||/[^A-Za-z0-9+/]/.test(input))
    throw Error('Нужны пиксели обложки.');
  const binary=atob(input),out=new Uint8Array(length);
  if(binary.length!==length)throw Error('Размер обложки.');
  for(let i=0;i<length;i++)out[i]=binary.charCodeAt(i);
  return bitmap(out);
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
  try{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=side;
    const ctx=canvas.getContext('2d',{alpha:false});
    ctx.fillStyle='#fff';ctx.fillRect(0,0,side,side);
    const box=Math.min(image.width,image.height);
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(image,(image.width-box)/2,(image.height-box)/2,box,box,0,0,side,side);
    const {data}=ctx.getImageData(0,0,side,side);
    const pixels=new Uint8Array(length);
    for(let i=0,j=0;i<length;i+=3,j+=4){
      pixels[i]=data[j+2];pixels[i+1]=data[j+1];pixels[i+2]=data[j];
    }
    return photoData(new Blob([bitmap(pixels)],{type:'image/bmp'}));
  }finally{image.close();}
}

// Для уже загруженного файла используем видимость сохранённой версии.
export function coverSource(item){
  return item.photo&&item.savedCover ? item.savedCover : item;
}
