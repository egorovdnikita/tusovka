import {toXY} from './city.mjs';

// Улицы, контуры домов, зелёные зоны и вода в одном локальном слое OSM.
// Переводим только видимые объекты в пиксели при перемещении карты.
function feature([name,...deltas]){
  let x=0,y=0,left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for(let i=0;i<deltas.length;i+=2){
    x+=deltas[i];y+=deltas[i+1];
    deltas[i]=x;deltas[i+1]=y;
    left=Math.min(left,x);right=Math.max(right,x);
    top=Math.min(top,y);bottom=Math.max(bottom,y);
  }
  return {name,path:deltas,left,top,right,bottom};
}

export function cityPainter(layers,osm){
  const groups=layers.map(layer=>layer.map(feature));
  return (ctx,view)=>{
    const {width,height,scale}=view,[cx,cy]=toXY(view);
    const sx=scale*.5226,sy=scale*1.1132;
    const X=x=>(x-cx)*sx+width/2,Y=y=>(cy-y)*sy+height/2;
    const styles=getComputedStyle(ctx.canvas);
    const color=name=>styles.getPropertyValue('--map-'+name).trim();
    const [base,water,park,block,path,street,main,ink,subtle,poi]=
      ['base','water','park','block','path','street','main','ink','subtle','poi'].map(color);
    ctx.fillStyle=base;ctx.fillRect(0,0,width,height);
    ctx.lineCap=ctx.lineJoin='round';
    const candidates=[],used=[],names=new Set();
    for(let layer=0;layer<groups.length;layer++){
      if(scale<[0,0,.17,.24,.12,.035,0,0][layer])continue;
      const fill=layer<3;
      const paint=[water,park,block,path,street,street,main,main][layer];
      const thickness=[0,0,0,2.4,5,10,15,19][layer];
      ctx.lineWidth=Math.max(layer>5?2:1,thickness*scale);
      ctx.fillStyle=ctx.strokeStyle=paint;
      ctx.beginPath();
      for(const {name,path:coords,left,right,top,bottom} of groups[layer]){
        if(X(left)>width+20||X(right)<-20||Y(top)<-20||Y(bottom)>height+20)continue;
        let x=X(coords[0]),y=Y(coords[1]),long=0,best;
        ctx.moveTo(x,y);
        for(let i=2;i<coords.length;i+=2){
          const nx=X(coords[i]),ny=Y(coords[i+1]);
          ctx.lineTo(nx,ny);
          if(name&&layer>=5){
            const a=Math.max(0,Math.min(width,x)),b=Math.max(0,Math.min(width,nx));
            const c=Math.max(0,Math.min(height,y)),d=Math.max(0,Math.min(height,ny));
            const len=Math.hypot(b-a,d-c);
            if(len>long){
              long=len;
              const ratio=Math.min(1,Math.max(0,Math.abs(nx-x)>Math.abs(ny-y)?
                ((a+b)/2-x)/(nx-x||1):((c+d)/2-y)/(ny-y||1)));
              best=[x+(nx-x)*ratio,y+(ny-y)*ratio,Math.atan2(ny-y,nx-x)];
            }
          }
          x=nx;y=ny;
        }
        if(fill)ctx.closePath();
        if(long>40&&scale>.03)candidates.push([name,long,layer,...best]);
      }
      if(fill)ctx.fill();else ctx.stroke();
    }
    ctx.textAlign='center';ctx.textBaseline='middle';
    function label(text,x,y,angle,size,paint){
      if(x<6||x>width-6||y<10||y>height-12||names.has(text)&&size>=12)return;
      const str=text.replace(/^улица /,'ул. ').replace(/ улица$/,' ул.').replace(/^проспект /,'пр. ');
      ctx.font='500 '+size+'px system-ui,sans-serif';
      const w=ctx.measureText(str).width/2;
      const dx=Math.abs(Math.cos(angle))*w+8,dy=Math.abs(Math.sin(angle))*w+9;
      if(x-dx<0||x+dx>width||y-dy<0||y+dy>height||
        used.some(r=>Math.abs(x-r[0])<dx+r[2]&&Math.abs(y-r[1])<dy+r[3]))return;
      used.push([x,y,dx,dy]);names.add(text);
      ctx.save();ctx.translate(x,y);ctx.rotate(Math.cos(angle)<0?angle+Math.PI:angle);
      ctx.strokeStyle=base;ctx.lineWidth=3;ctx.strokeText(str,0,0);
      ctx.fillStyle=paint;ctx.fillText(str,0,0);ctx.restore();
    }
    candidates.sort((a,b)=>b[2]-a[2]||b[1]-a[1]);
    for(const [name,len,layer,x,y,a] of candidates)label(name,x,y,a,layer>5?13:12,ink);
    if(scale>=.105)for(const [name,,x,y] of osm.places){
      if(name.length<34)label(name,X(x),Y(y),0,12,poi);
    }
    if(scale>=.38)for(const [,n,x,y] of osm.houses)label(n,X(x),Y(y),0,11,subtle);
  };
}
