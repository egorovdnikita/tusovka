import qrcode from './qrcode.mjs';
import {invitation} from './experience.mjs';
import {fullDate,themes} from './meetings.mjs';

export function storyURL(item,base){
  if(!item.listed||item.snapshot)throw Error('Закрытые встречи нельзя экспортировать.');
  const page=new URL(base);
  const target=page.origin+page.pathname;
  if(item.version||item.scene){
    return target+'#meeting-'+item.id;
  }
  return target+invitation(item);
}
export function codeFor(url){
  const qr=qrcode(0,'M');
  qr.addData(url);qr.make();return qr;
}

// Сохраняем целые эмодзи и переносим даже длинное слово без пробелов.
export function wrapText(text,width,measure){
  const rows=[];
  let line='';
  const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter('ru'):null;
  for(const word of text.trim().split(/\s+/)){
    const next=line?line+' '+word:word;
    if(measure(next)<=width){line=next;continue;}
    if(line)rows.push(line);
    line='';
    for(const part of segmenter?segmenter.segment(word):word){
      const char=part.segment??part;
      if(line&&measure(line+char)>width){rows.push(line);line='';}
      line+=char;
    }
  }
  if(line)rows.push(line);
  return rows;
}

// Учитываем сдвиг всей карточки и целый размер модуля. Четыре белых
// модуля с каждой стороны кода остаются свободными для сканера.
export function qrBounds({a:scale,e:dx,f:dy},x,y,side,n){
  const cell=Math.floor(side*scale/(n+8));
  const left=Math.round(dx+(x+side/2)*scale-n*cell/2);
  const top=Math.round(dy+(y+side/2)*scale-n*cell/2);
  return {left,top,cell};
}

function drawQR(ctx,url,x,y,side){
  const qr=codeFor(url),n=qr.getModuleCount();
  const {left,top,cell}=qrBounds(ctx.getTransform(),x,y,side,n);
  ctx.save();
  ctx.resetTransform();
  ctx.fillStyle='#000';
  for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(qr.isDark(i,j))
    ctx.fillRect(left+j*cell,top+i*cell,cell,cell);
  ctx.restore();
}

export async function drawStory(canvas,item,url,art){
  const {cover,avatar,author,ink,background,surface,rounded,muted}=art;
  canvas.width=1080;canvas.height=1920;
  const c=canvas.getContext('2d'),scale=canvas.width/393,height=canvas.height/scale;
  c.scale(scale,scale);
  const rect=(x,y,w,h,r,fill)=>{
    c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=fill;c.fill();
  };
  const photo=(img,x,y,size,r)=>{
    c.save();
    c.beginPath();c.roundRect(x,y,size,size,r);c.clip();
    const crop=Math.min(img.naturalWidth,img.naturalHeight);
    c.drawImage(img,(img.naturalWidth-crop)/2,(img.naturalHeight-crop)/2,crop,crop,x,y,size,size);
    c.restore();
  };
  const font=(size,weight)=>{c.font=weight+' '+size+'px '+rounded;};
  const measure=str=>c.measureText(str).width;
  const text=(str,x,y,size,weight=600,align='center',color=ink)=>{
    font(size,weight);c.textBaseline='middle';c.textAlign=align;c.fillStyle=color;c.fillText(str,x,y);
  };
  const topic=themes[item.theme]||themes.other;
  const date=fullDate(item.date).replace(/\s*г\.$/,'');
  const name=author?.name;
  let title,total,coverSize,size=24;
  const headerH=name?66:0;
  // В макете фото 164, заголовок 24/29 и две колонки по 176,5. При
  // длинном адресе сначала уменьшаем фото, затем кегль заголовка.
  font(14,600);
  const place=wrapText(item.place,136.5,measure);
  const infoH=72+Math.max(2,place.length)*17;
  const footerH=108;
  do{
    font(size,700);
    title=wrapText(item.title,361,measure);
    const fixed=headerH+title.length*(size+5)+72+infoH+16+footerH;
    coverSize=cover?Math.min(164,Math.max(76,height-48-fixed-16)):0;
    total=fixed+(coverSize?coverSize+16:0);
    if(total<=height-40||size<=15)break;
    size--;
  }while(true);
  const fit=Math.min(1,(height-32)/total);
  rect(0,0,393,height,0,background);
  c.translate(196.5*(1-fit),(height-total*fit)/2);
  c.scale(fit,fit);
  let y=0;
  if(name){
    let authorSize=16;
    font(authorSize,700);
    while(measure(name)>292&&authorSize>11)font(--authorSize,700);
    let label=name;
    if(measure(name)>292){
      const chars=Array.from(name);
      while(measure(chars.join('')+'…')>292)chars.pop();
      label=chars.join('')+'…';
    }
    const inset=avatar||author.emoji?48:16;
    const width=inset+measure(label)+16,left=(393-width)/2;
    rect(left,0,width,50,25,surface);
    if(avatar)photo(avatar,left+8,9,32,16);
    else if(author.emoji)rect(left+8,9,32,32,16,art.tint);
    if(author.emoji){
      if(avatar)rect(left+24,25,18,18,9,art.tint);
      text(author.emoji,left+(avatar?33:24),avatar?34:25,avatar?13:19,400);
    }
    text(label,left+inset,25,authorSize,700,'left');
    y=headerH;
  }
  if(coverSize){photo(cover,(393-coverSize)/2,y,coverSize,coverSize*48/164);y+=coverSize+16;}
  for(const row of title){text(row,196.5,y+(size+5)/2,size,700);y+=size+5;}
  y+=16;
  font(14,600);
  const chip=measure(topic)+24+(art.topic?24:0),start=(393-chip)/2;
  rect(start,y,chip,40,20,surface);
  if(art.topic)c.drawImage(art.topic,start+12,y+11,18,18);
  text(topic,start+(art.topic?36:12),y+20,14,600,'left');
  y+=56;
  for(const x of [16,200.5])rect(x,y,176.5,infoH,32,surface);
  c.drawImage(art.clock,36,y+20,24,24);
  c.drawImage(art.pin,222.5,y+22,20,20);
  text(date,36,y+60.5,14,600,'left');
  text(item.time+' · Якутск',36,y+77.5,14,600,'left');
  place.forEach((row,i)=>text(row,220.5,y+60.5+i*17,14,600,'left'));
  y+=infoH+16;
  rect(16,y,361,footerH,32,surface);
  text('Тусовка',36,y+41,22,700,'left');
  text(item.sample?'Пример встречи':'Открыть встречу по QR',36,y+68,14,600,'left',muted);
  rect(273,y+8,92,92,14,'#fff');
  drawQR(c,url,275,y+10,88);
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('PNG')),'image/png'));
}
