import {visibleTiles,tileRect,tileRequest,mockTile,createTileQueue} from '../src/tiles.mjs';
import {createElement,Fragment,useEffect,useLayoutEffect,useRef,useState} from '../vendor/ui.js';
import {between,limit,offset,pan,zoomAt} from '../src/discovery.mjs';

const reduce=matchMedia('(prefers-reduced-motion: reduce)');

// Движение карты независимо от скорости сети. Жест можно перехватить в любой момент.
export function useCamera(box,initial,scale,top,bottom,choose) {
  const [camera,setCamera]=useState(null);
  const view=camera || initial;
  const engine=useRef({points:new Map()});
  const m=engine.current;
  useLayoutEffect(()=>{m.view=view;m.scale=scale;m.shift=(top-bottom)/2;},[view,scale,top,bottom]);
  function halt(){
    cancelAnimationFrame(m.raf);
    m.target=null;
  }
  function draw(next){
    m.view=next;
    setCamera(next);
  }
  function fly(next,duration=360){
    const from=m.view;
    halt();choose('');
    if(reduce.matches){draw(next);return;}
    const start=performance.now();
    m.target=next;
    function tick(now){
      const t=limit((now-start)/duration,0,1);
      draw(between(from,next,1-(1-t)**3));
      if(t<1)m.raf=requestAnimationFrame(tick);
      else m.target=null;
    }
    m.raf=requestAnimationFrame(tick);
  }
  function zoom(step,x,y,duration) {
    const base=m.target||m.view;
    fly(zoomAt(base,base.zoom+step,x,y),duration);
  }
  useEffect(()=>{
    const el=box.current,points=m.points;
    function anchor(x,y) {
      const r=el.getBoundingClientRect();
      return [(x-r.left-r.width/2)/m.scale,(y-r.top-r.height/2-m.shift)/m.scale];
    }
    function pair(){
      const [a,b]=points.values();
      if(!b)return {...a,span:0};
      return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,span:Math.max(1,Math.hypot(b.x-a.x,b.y-a.y))};
    }
    function reset(){
      m.origin=pair();m.base=m.view;
      m.last={...m.origin,time:performance.now(),vx:0,vy:0};
      m.anchor=anchor(m.origin.x,m.origin.y);
    }
    function down(e){
      if(e.button!==0 || e.target.closest('a,.ya-switch,.ya-credits,.map-opt,.map-controls,.map-hint,.map-status') || points.size>=2)return;
      halt();
      if(!points.size){m.moved=false;m.block=false;}
      points.set(e.pointerId,{x:e.clientX,y:e.clientY});
      reset();
      if(!e.target.closest('.marker'))el.setPointerCapture(e.pointerId);
    }
    function move(e){
      if(!points.has(e.pointerId))return;
      points.set(e.pointerId,{x:e.clientX,y:e.clientY});
      const p=pair(),o=m.origin,last=m.last;
      const dx=p.x-o.x,dy=p.y-o.y;
      if(!m.moved && !p.span && Math.hypot(dx,dy)<4)return;
      if(!m.moved) {m.moved=true;choose('');}
      if(!el.hasPointerCapture(e.pointerId))el.setPointerCapture(e.pointerId);
      const ratio=p.span/o.span || 1;
      const zoomed=p.span ? zoomAt(m.base,m.base.zoom+Math.log2(ratio),...m.anchor) : m.base;
      m.pending=pan(zoomed,-dx/m.scale,-dy/m.scale);
      const time=performance.now(),dt=Math.max(6,time-last.time);
      m.last={...p,time,vx:.55*last.vx+.45*(p.x-last.x)/dt,vy:.55*last.vy+.45*(p.y-last.y)/dt};
      if(!m.frame)m.frame=requestAnimationFrame(()=>{m.frame=null;draw(m.pending);});
    }
    function stop(e){
      if(!points.delete(e.pointerId))return;
      if(m.frame){cancelAnimationFrame(m.frame);m.frame=null;draw(m.pending);}
      if(points.size){reset();return;}
      m.block=m.moved;
      if(!m.moved){if(!e.target.closest('.marker'))choose('');return;}
      const {time,vx,vy}=m.last;
      if(e.type!=='pointerup'||performance.now()-time>85||Math.hypot(vx,vy)<.13||reduce.matches)return;
      const distance=-Math.min(165,220/Math.hypot(vx,vy))/m.scale;
      fly(pan(m.view,vx*distance,vy*distance),430);
    }
    function click(e){
      if(m.block && e.detail && e.target.closest('.marker')){e.preventDefault();e.stopPropagation();}
      m.block=false;
    }
    function wheel(e){
      if(e.target.closest('.map-hint,.map-status'))return;
      e.preventDefault();
      const delta=e.deltaY*(e.deltaMode===1?18:e.deltaMode===2?400:1);
      if(e.deltaX && !e.ctrlKey && Math.abs(e.deltaX)>Math.abs(delta)){
        fly(pan(m.target||m.view,e.deltaX/m.scale,delta/m.scale),150);
      }else if(delta) zoom(limit(-delta/(e.ctrlKey?100:440),-.8,.8),...anchor(e.clientX,e.clientY),205);
    }
    function double(e){
      if(!e.target.closest('button,a'))zoom(1,...anchor(e.clientX,e.clientY),340);
    }
    const handlers={pointerdown:down,pointermove:move,pointerup:stop,pointercancel:stop,wheel,dblclick:double,click};
    for(const [type,fn] of Object.entries(handlers))el.addEventListener(type,fn,{passive:false,capture:type==='click'});
    return ()=>{
      for(const [type,fn] of Object.entries(handlers))el.removeEventListener(type,fn,type==='click');
      halt();cancelAnimationFrame(m.frame);points.clear();
    };
  },[]);
  return {view,fly,zoom};
}

// Две подложки 2ГИС. Общий план заполняет края во время жеста,
// детальный меняется только после декодирования следующего изображения.
export function Raster({view,w,h,scale,top,bottom,coarse=false,onFailure,onReady}) {
  const [layers,setLayers]=useState([]);
  const latest=useRef();
  const z=limit(Math.round(view.zoom)-(coarse?2:0),1,17);
  const width=Math.min(960,Math.ceil(w/scale)+260);
  const height=Math.min(960,Math.ceil(h/scale)+260);
  const center=pan(view,0,(bottom-top)/(2*scale)).center;
  const url='https://static.maps.2gis.com/1.0?center='+center.join(',')+'&zoom='+z+'&size='+width+','+height;
  useEffect(()=>{
    const last=latest.current;
    if(last && last.zoom===z && last.width===width && last.height===height){
      const [dx,dy]=offset(center,last);
      if(Math.max(Math.abs(dx),Math.abs(dy))<(coarse?68:25))return;
    }
    let stale=false;
    const timer=setTimeout(async()=>{
      const image=new Image();
      image.src=url;
      try{await image.decode();}
      catch{if(!stale&&!last&&!coarse)onFailure();return;}
      if(stale)return;
      const layer={center,zoom:z,url,width,height};
      latest.current=layer;
      setLayers(prev=>[...prev.slice(-1),layer]);
      if(!coarse)onReady();
    },last?(coarse?180:95):0);
    return ()=>{stale=true;clearTimeout(timer);};
  },[url]);
  return layers.map(layer=>{
    const [x,y]=offset(layer.center,view);
    const k=scale*2**(view.zoom-layer.zoom);
    return <img key={layer.url} className="base-map" alt={coarse?'':'Карта Якутска, 2ГИС'} draggable="false" src={layer.url}
      style={{width:layer.width,height:layer.height,transform:'translate3d('+(x*scale-layer.width/2)+'px,'+(y*scale+(top-bottom)/2-layer.height/2)+'px,0) scale('+k+')'}}/>;
  });
}

// Обычный img не даёт прочитать HTTP-статус ошибки. На новом локальном
// сервере один и тот же запрос возвращает PNG или безопасную диагностику.
function TileImage({url,id,fetchTile,style,onLoad,onFailure}){
  const [src,setSrc]=useState('');
  const readResponse=(!!fetchTile||document.documentElement.dataset.tileDiagnostics==='1') && url.startsWith('/api/tiles/');
  useEffect(()=>{
    if(!readResponse)return;
    const controller=new AbortController();
    const {signal}=controller;
    let objectURL;
    async function load(){
      const response=fetchTile?await fetchTile(id,signal):await fetch(url,{signal,mode:'same-origin',credentials:'omit',cache:'no-store',
        redirect:'error',headers:{'X-Tusovka-Tile':'1'}});
      if(!response.ok){
        if(fetchTile){if(!signal.aborted)onFailure();return;}
        const data=await response.json().catch(()=>null);
        if(!signal.aborted)onFailure({localStatus:response.status,diagnostic:data?.diagnostic});
        return;
      }
      const blob=await response.blob();
      if(signal.aborted)return;
      if(blob.type!=='image/png'){onFailure();return;}
      objectURL=URL.createObjectURL(blob);
      setSrc(objectURL);
    }
    load().catch(()=>{if(!signal.aborted)onFailure();});
    return ()=>{
      controller.abort();
      if(objectURL)URL.revokeObjectURL(objectURL);
    };
  },[url,readResponse,fetchTile]);
  if(readResponse&&!src)return null;
  return <img data-tile={id} src={readResponse?src:url} onLoad={onLoad}
    onError={()=>onFailure()} alt="" draggable="false" style={style}/>;
}

// Меняем набор изображений только после остановки камеры. Во время жеста
// сдвигаем уже видимые тайлы вместе с метками. На ошибке остаётся схема.
const scheduleTiles=createTileQueue({
  interval:['review','board'].includes(document.documentElement.dataset.deployment)?100:50
});
function usePixelRatio(){
  const dpr=window.devicePixelRatio||1;
  const [,redraw]=useState(0);
  useEffect(()=>{
    const query=matchMedia('(resolution: '+dpr+'dppx)');
    const update=()=>{
      if(!document.hidden && dpr!==(window.devicePixelRatio||1))redraw(n=>n+1);
    };
    // Chrome может изменить DPR без событий resize и change. Сверяем только
    // локальное свойство, пока слой смонтирован. При том же DPR нет перерисовки.
    const timer=setInterval(update,1000);
    document.addEventListener('visibilitychange',update);
    query.addEventListener('change',update);
    window.addEventListener('resize',update);
    update();
    return ()=>{
      clearInterval(timer);
      document.removeEventListener('visibilitychange',update);
      query.removeEventListener('change',update);
      window.removeEventListener('resize',update);
    };
  },[dpr]);
  return dpr;
}
export function TileLayer({frame,mode,fetchTile,onFailure,onReady}) {
  const dpr=usePixelRatio();
  const tiles=visibleTiles({...frame,dpr});
  const signature=tiles.map(tile=>tile.id).join('|');
  const images=useRef(new Map());
  const layer=useRef();
  function checkLoaded(){
    if(!onReady||!layer.current)return;
    const displayed=Array.from(layer.current.children);
    onReady(tiles.length>0 && displayed.length===tiles.length &&
      displayed.every(img=>img.complete&&img.naturalWidth===256&&img.naturalHeight===256));
  }
  useLayoutEffect(checkLoaded,[signature]);
  const [,redraw]=useState(0);
  useEffect(()=>{
    let stop;
    const timer=setTimeout(()=>{
      if(!tiles.length){onFailure();return;}
      const current=new Set(tiles.map(tile=>tile.id));
      for(const key of images.current.keys())if(!current.has(key))images.current.delete(key);
      const distance=t=>Math.hypot(t.left+(t.size-frame.w)/2,t.top+(t.size-frame.h-frame.top+frame.bottom)/2);
      const pending=tiles.filter(tile=>!images.current.has(tile.id)).sort((a,b)=>distance(a)-distance(b));
      stop=scheduleTiles(pending,tile=>{
        images.current.set(tile.id,mode==='yandex'?'/api/tiles/'+tile.id:mockTile(tileRequest(tile),mode));
        redraw(n=>n+1);
      },onFailure);
    },100);
    return ()=>{clearTimeout(timer);stop?.();};
  },[signature,mode]);
  return <div ref={layer} className="tile-layer" aria-hidden="true" data-count={tiles.length}>
    {tiles.map(({id,left,top,size})=>images.current.has(id) && <TileImage key={id} id={id} fetchTile={fetchTile}
      url={images.current.get(id)} onLoad={onReady?checkLoaded:undefined} onFailure={onFailure}
      style={tileRect({left,top,size},dpr)}/>)}
  </div>;
}
