// Фиксированные оттенки для осьминога и улыбки. Для остальных берём оттенок системного глифа.
const examples=new Map([['🐙','#ffcfcf'],['😀','#f8e7c4']]);
const neutral='#e2e7ed';
const cache=new Map();
let context;

export function mutedTint(pixels){
  // Прозрачные края, белые блики и тёмные контуры почти не влияют на тон.
  const weights=new Float64Array(12);
  let area=0;
  for(let i=0;i<pixels.length;i+=4){
    const alpha=pixels[i+3]/255;
    if(!alpha)continue;
    area+=alpha;
    const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
    const high=Math.max(r,g,b),chroma=high-Math.min(r,g,b);
    if(chroma<24)continue;
    const hue=high===r?(g-b)/chroma:high===g?2+(b-r)/chroma:4+(r-g)/chroma;
    const bin=(Math.round(hue*2)+12)%12;
    weights[bin]+=alpha*chroma*chroma;
  }
  const peak=Math.max(...weights);
  if(!area||peak<area*600)return neutral;
  const hue=weights.indexOf(peak)*30;
  return 'hsl('+hue+' 82% 90%)';
}

export function emojiTint(face){
  if(examples.has(face))return examples.get(face);
  if(cache.has(face))return cache.get(face);
  let tint=neutral;
  try{
    if(!context){
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=48;
      context=canvas.getContext('2d',{willReadFrequently:true});
      context.font='36px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
      context.textAlign='center';
      context.textBaseline='middle';
    }
    context.clearRect(0,0,48,48);
    context.fillText(face,24,24,48);
    tint=mutedTint(context.getImageData(0,0,48,48).data);
  }catch{
    // Браузер может ограничивать чтение пикселей. Сам эмодзи остаётся видимым.
  }
  if(cache.size>=512)cache.delete(cache.keys().next().value);
  cache.set(face,tint);
  return tint;
}
