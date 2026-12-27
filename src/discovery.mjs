import { validPoint, pickPoint } from './meetings.mjs';

export const campus = {center:[129.705,62.02072],zoom:15};
export const limit = (n,min,max)=>Math.max(min,Math.min(n,max));
export function offset(point,view) {
  const k = 256*2**view.zoom/(2*Math.PI);
  const latitude = lat=>Math.asinh(Math.tan(lat*Math.PI/180));
  return [(point[0]-view.center[0])*Math.PI/180*k,(latitude(view.center[1])-latitude(point[1]))*k];
}
export function pan(view,x,y) {
  const [lng,lat]=pickPoint(view.center,view.zoom,x,y);
  return {...view,center:[limit(lng,-180,180),limit(lat,-85,85)]};
}
export function placesOf(items) {
  const groups = new Map();
  for(const item of items) {
    if (!item.listed || !validPoint(item.point)) continue;
    const id=item.point.join(',');
    if (!groups.has(id)) groups.set(id,{id,point:item.point,items:[]});
    groups.get(id).items.push(item);
  }
  return [...groups.values()].map(group=>{
    const words = [...new Set(group.items.map(i=>i.shortPlace || i.place.split(',')[0]))];
    const name=words.includes('ЦСИ') && words.includes('ГУК') ? 'ГУК и ЦСИ' : words[0];
    return {...group,name:name.replace('СК «Триумф»','Триумф').replace('Общага №20','Общага 20').replace('Нацбиблиотека','Библиотека')};
  });
}
export function overview(groups,w,h) {
  if(!groups.length) return campus;
  if(groups.length===1) return {center:groups[0].point,zoom:16};
  const center = [0,1].map(i=>{
    const a=groups.map(g=>g.point[i]);
    return +((Math.min(...a)+Math.max(...a))/2).toFixed(6);
  });
  let zoom=17;
  while(zoom>1 && groups.some(g=>{
    const [x,y]=offset(g.point,{center,zoom});
    return Math.abs(x)>w/2-50 || Math.abs(y)>h/2-56;
  })) zoom--;
  return {center,zoom};
}

// Группируем только тесно расположенные метки. Внутри одного здания список общий.
export function markers(groups,view,w,h,{scale=1,top=0,bottom=0}={}) {
  const pins=[];
  for(const group of groups) {
    let [x,y]=offset(group.point,view);
    x=x*scale+w/2; y=y*scale+(h+top-bottom)/2;
    if(x<0 || x>w || y<top || y>h-bottom) continue;
    const occupied=pins.find(p=>Math.abs(p.x-x)<36 && Math.abs(p.y-y)<48);
    if (occupied) {occupied.groups.push(group);occupied.items.push(...group.items);continue;}
    pins.push({x,y,groups:[group],items:[...group.items]});
  }
  // Оставляем подписи и миниатюры в пределах подложки, при смещении рисуем выноску.
  const used=[];
  for (const pin of pins) {
    let best;
    for(let dx=-100;dx<=100;dx+=10) for(let dy=-100;dy<=100;dy+=10) {
      const cx=limit(pin.x+dx,46,w-46),cy=limit(pin.y+dy,top+42,h-bottom-44);
      const d=(cx-pin.x)**2+(cy-pin.y)**2;
      if(best && d>=best.distance)continue;
      if (used.some(p=>Math.abs(p.cx-cx)<90 && Math.abs(p.cy-cy)<82)) continue;
      if(!bottom && cy>h-98 && (cx<96 || cx>w-160)) continue;
      best={cx,cy,d:Math.sqrt(d),distance:d};
    }
    Object.assign(pin,best || {cx:pin.x,cy:pin.y,d:0});
    used.push(pin);
  }
  return pins;
}

// Опорная точка под пальцами или курсором сохраняет положение на экране.
export function zoomAt(view,zoom,x=0,y=0) {
  zoom=limit(zoom,1,17);
  const k=1-2**(view.zoom-zoom);
  return {...pan(view,x*k,y*k),zoom};
}
export function between(a,b,t) {
  if(t>=1)return b;
  const zoom=a.zoom+(b.zoom-a.zoom)*t;
  const [dx,dy]=offset(b.center,a);
  const f=a.zoom===b.zoom ? t : (1-2**(a.zoom-zoom))/(1-2**(a.zoom-b.zoom));
  return {...pan(a,dx*f,dy*f),zoom};
}

// Локальная схема формы. Используются только ориентиры прототипа.
// Выбранный пиксель переводится в координаты в той же проекции, что и общая карта.
export const pickerCity={center:[129.7264,62.04665],zoom:10.65};
export function pickerPoint(view,rect,x,y){
  const {width,height,left,top}=rect;
  if(![width,height,left,top,x,y].every(Number.isFinite)||width<=0||height<=0||
     x<left||y<top||x>left+width||y>top+height)return null;
  const point=pickPoint(view.center,view.zoom,x-left-width/2,y-top-height/2);
  return validPoint(point)?point:null;
}

export function localLandmarks(places,view,width,height,selected){
  const used=[],points=[];
  const position=point=>{
    const [dx,dy]=offset(point,view);
    return {x:width/2+dx,y:height/2+dy};
  };
  if(selected){
    const {x,y}=position(selected);
    used.push({left:x-15,right:x+15,top:y-30,bottom:y+5});
  }
  // Сначала ставим все видимые точки, затем ищем свободную сторону для подписи.
  for(const {name,point} of places){
    const {x,y}=position(point);
    if(x<5||y<5||x>width-5||y>height-5||points.some(p=>Math.hypot(x-p.x,y-p.y)<6))continue;
    points.push({name,x,y});
    used.push({left:x-5,right:x+5,top:y-5,bottom:y+5});
  }
  for(const place of points){
    const {x,y,name}=place;
    const size=Math.ceil(name.length*8.5)+8;
    const sides=[[x-8-size,y-9,'right'],[x+8,y-9,'left']];
    if(x>=width/2)sides.reverse();
    const middle=limit(x-size/2,6,width-size-6);
    sides.push([middle,y-26,'center'],[middle,y+8,'center'],
      [x-8-size,y-24,'right'],[x+8,y-24,'left'],[x-8-size,y+6,'right'],[x+8,y+6,'left']);
    for(const [left,top,textAlign] of sides){
      const right=left+size,bottom=top+18;
      if(left<6||right>width-6||top<5||bottom>height-5)continue;
      if(used.some(b=>left<b.right&&right>b.left&&top<b.bottom&&bottom>b.top))continue;
      used.push({left,right,top,bottom});
      place.label={left,top,width:size,textAlign};
      break;
    }
  }
  return points;
}
