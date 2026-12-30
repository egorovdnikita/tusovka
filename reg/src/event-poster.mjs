import {codeFor,qrBounds,wrapText} from './story.mjs';
import {themes,when} from './meetings.mjs';
import {checkPaths} from './symbols.js';

// StoryInvitation в Figma масштабирован до 42% от исходной сетки 558 × 992.
// В PNG прямые границы модулей QR остаются на целых физических пикселях.
const width=558,height=992;
function drawCode(ctx,url){
  const qr=codeFor(url),n=qr.getModuleCount();
  const {left,top,cell}=qrBounds(ctx.getTransform(),50,782,160,n);
  if(cell<1)throw Error('QR');
  ctx.save();
  ctx.resetTransform();
  ctx.fillStyle='#000';
  for(let row=0;row<n;row++)for(let col=0;col<n;col++){
    if(qr.isDark(row,col))ctx.fillRect(left+col*cell,top+row*cell,cell,cell);
  }
  ctx.restore();
}

function crop(ctx,img,x,y,w,h){
  const factor=Math.max(w/img.naturalWidth,h/img.naturalHeight);
  const sw=w/factor,sh=h/factor;
  ctx.drawImage(img,(img.naturalWidth-sw)/2,(img.naturalHeight-sh)/2,sw,sh,x,y,w,h);
}

// В заголовке Figma допускает перенос после дефиса. Разрезаем только
// составные слова, пробелы и целые эмодзи обрабатывает общий wrapText.
function wrapHeadline(text,width,measure){
  const rows=[];
  let tail='';
  for(const part of text.split(/(?<=\p{L}-)(?=\p{L})/u)){
    if(tail&&measure(tail+part.split(/\s/,1)[0])>width){
      rows.push(tail);
      tail='';
    }
    const wrapped=wrapText(tail+part,width,measure);
    tail=wrapped.pop()||'';
    rows.push(...wrapped);
  }
  if(tail)rows.push(tail);
  return rows;
}

export function drawInvitation(canvas,item,url,{cover,avatar,letter,tint,rounded,verified}){
  canvas.width=1080;
  canvas.height=1920;
  const ctx=canvas.getContext('2d');
  ctx.scale(canvas.width/width,canvas.height/height);
  const box=(x,y,w,h,r,fill)=>{
    ctx.beginPath();
    ctx.roundRect(x,y,w,h,r);
    ctx.fillStyle=fill;
    ctx.fill();
  };
  const font=(size,weight)=>{ctx.font=weight+' '+size+'px '+rounded;};
  const measure=value=>ctx.measureText(value).width;
  const text=(value,x,y,size,weight=700,color='#fff',align='left',maxWidth=width)=>{
    font(size,weight);
    ctx.textBaseline='middle';
    ctx.textAlign=align;
    ctx.fillStyle=color;
    ctx.fillText(value,x,y,maxWidth);
  };
  // Дополнительные строки адреса забирают пространство над карточками.
  // Подбираем кегль для всех строк, не отсекая номер корпуса и время.
  function fit(value,w,h,start,ratio,weight=700,wrap=wrapText){
    for(let size=start;size>0;size--){
      font(size,weight);
      const rows=value.split('\n').flatMap(line=>wrap(line,w,measure));
      const step=size*ratio;
      if(step*rows.length<=h)return {rows,step,size,weight,width:Math.max(...rows.map(measure))};
    }
    throw Error('Не удалось уместить текст');
  }
  const render=(block,x,y,maxWidth)=>block.rows.forEach((line,i)=>
    text(line,x,y+block.step*(i+.5),block.size,block.weight,'#fff','left',maxWidth));
  box(0,0,width,height,0,'#000');
  if(cover){
    crop(ctx,cover,0,0,width,height);
    box(0,0,width,height,0,'#0000008f');
  }
  const {name,emoji}=item.author;
  box(34,38,66,66,33,tint);
  if(avatar){
    ctx.save();
    ctx.clip();
    crop(ctx,avatar,34,38,66,66);
    ctx.restore();
  }else text(emoji,67,71,39,400,'#000','center');
  // Место для галочки оставляем только при подтверждении Telegram.
  const withBadge=item.author.telegramVerified===true;
  const nameWidth=withBadge?356:404;
  const identity=fit(name,nameWidth,66,38,20/16,600);
  render(identity,120,71-identity.rows.length*identity.step/2,nameWidth);
  if(withBadge){
    ctx.save();
    ctx.translate(129+Math.min(nameWidth,identity.width),52);
    ctx.scale(38/16,38/16);
    ctx.fillStyle=verified;
    ctx.fill(new Path2D(checkPaths.verified),'evenodd');
    ctx.restore();
  }

  const place=fit(item.place,200,188,26,34/26);
  const time=fit(when(item).replace(', ', ',\n'),200,188,26,34/26);
  const infoHeight=Math.max(154,86+Math.ceil(Math.max(place.rows.length*place.step,time.rows.length*time.step)));
  const infoTop=740-infoHeight;
  const pillTop=infoTop-134;
  const title=fit(item.title,490,pillTop-178,46,52/46,700,wrapHeadline);
  render(title,34,158,490);
  // Длинный заголовок уменьшает только иллюстрацию в свободном углу строки категории.
  const letterTop=Math.max(infoTop-200,158+title.rows.length*title.step+12);
  const letterSize=Math.min(144,infoTop-44-letterTop);
  ctx.drawImage(letter,442-letterSize/2,letterTop,letterSize,letterSize);
  box(34,pillTop,198,64,32,'#fff');
  text(themes[item.theme]||themes.other,133,pillTop+32,26,600,'#000','center',168);
  for(const [x,label,block] of [[32,'Когда',time],[286,'Где',place]]){
    box(x,infoTop,240,infoHeight,36,'#7373733d');
    text(label,x+22,infoTop+35,24,500);
    render(block,x+22,infoTop+60,200);
  }
  box(32,764,494,196,46,'#fff');
  drawCode(ctx,url);
  text('Тусовка',228,829,42,700,'#000');
  text('Открыть встречу',228,877,26,500,'#000','left',272);
  text('по QR-коду',228,911,26,500,'#000');
}
