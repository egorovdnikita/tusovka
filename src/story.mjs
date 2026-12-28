import {staticDemo,api} from './api.mjs';
import qrcode from './qrcode.mjs';
import {invitation} from './experience.mjs';
import {fullDate} from './meetings.mjs';

export function storyURL(item,base){
  const page=new URL(base);
  const target=page.origin+page.pathname;
  if(item.version||item.scene){
    if(!item.listed)throw Error('Закрытые встречи нельзя экспортировать.');
    return target+'#meeting-'+item.id;
  }
  return target+invitation(item);
}
export function codeFor(url){
  const qr=qrcode(0,'M');
  qr.addData(url);qr.make();return qr;
}

function lines(ctx,text,width) {
  const out=[];
  let line='';
  for(const word of text.trim().split(/\s+/)){
    if(line && ctx.measureText(line+' '+word).width>width){out.push(line);line='';}
    if(line)line+=' ';
    for(const char of word) {
      if(ctx.measureText(line+char).width>width){out.push(line);line='';}
      line+=char;
    }
  }
  return out.concat(line);
}
export async function drawStory(canvas,item,src,url) {
  const c=canvas.getContext('2d');
  const ink='#171717',white='#fff';
  const colors=getComputedStyle(canvas);
  const tint=colors.getPropertyValue('--glow').trim()||'#e6e6ea';
  const light=colors.getPropertyValue('--light').trim()||'#f8f8f8';
  const gradient=c.createLinearGradient(0,0,1080,1800);
  gradient.addColorStop(0,tint);gradient.addColorStop(.52,light);gradient.addColorStop(1,tint);
  const img=new Image();
  if(src)img.src=src;
  await Promise.all([document.fonts.load('650 64px "Inter Tight"','Встреча'),src?img.decode().catch(()=>null):null]);
  const rect=(x,y,w,h,r,fill)=>{c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=fill;c.fill()};
  const text=(str,x,y,size,weight=620,fill=ink)=>{
    c.fillStyle=fill;c.font=weight+' '+size+'px "Inter Tight", sans-serif';c.fillText(str,x,y);
  };
  rect(0,0,1080,1920,0,gradient);
  c.textAlign='center';
  text('Тусовки',540,164,48,680);
  // Без фотографии поднимаем текст и уменьшаем белую карточку вокруг него.
  const offset=img.naturalWidth?0:592;
  c.save();
  c.translate(0,-offset/2);
  rect(56,224+offset,968,1472-offset,80,white);
  if(img.naturalWidth) {
    c.save();rect(92,260,896,592,56,gradient);c.clip();
    const scale=Math.max(896/img.width,592/img.height);
    c.drawImage(img,540-img.width*scale/2,556-img.height*scale/2,img.width*scale,img.height*scale);
    c.restore();
  }
  c.textAlign='left';
  let size=76,title,place;
  do{
    c.font='700 '+size+'px "Inter Tight",sans-serif';title=lines(c,item.title,846);
    if(title.length*size*1.12<=260)break;
    size-=2;
  }while(size>27);
  title.forEach((row,i)=>text(row,118,888+size+i*size*1.12,size,700));
  const day=fullDate(item.date).split(' ').slice(0,2).join(' ');
  text(day+' · '+item.time+'  /  Якутск',118,1212,46);
  let sub=42;
  do{
    c.font='540 '+sub+'px "Inter Tight",sans-serif';place=lines(c,item.place,846);
    if(place.length*sub*1.12<=136)break;
    sub-=2;
  }while(sub>21);
  place.forEach((row,i)=>text(row,118,1230+sub+i*sub*1.12,sub,540,'#565354'));
  const qr=codeFor(url),n=qr.getModuleCount(),cell=Math.floor(280/n);
  c.fillStyle=ink;
  for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(qr.isDark(i,j))
    c.fillRect(942-(n-j)*cell,1648-(n-i)*cell,cell,cell);
  text(item.sample?'Пример встречи':'Локальная встреча',118,1500,48,700);
  text(staticDemo||api.board?'Откройте встречу':'QR работает на этом',118,1564,38,520,'#565354');
  text(staticDemo||api.board?'по QR-коду':'компьютере',118,1612,38,520,'#565354');
  c.restore();
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error()),'image/png'));
}
