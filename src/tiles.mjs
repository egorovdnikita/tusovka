import {validPoint} from './meetings.mjs';

// Описание формата Tiles API. Авторизация остаётся на сервере.
export const tilesConfig=Object.freeze({
  endpoint:'https://tiles.api-maps.yandex.ru/v1/tiles/',
  lang:'ru_RU',projection:'web_mercator',l:'map',tileSize:256,
  localPicker:true,privateLayer:false,maxSourceZoom:17,maxVisible:192
});

// Параметры URL не могут включить сеть или подменить адрес провайдера.
export function tileMode(href,staticDemo){
  const url=new URL(href);
  if(staticDemo||url.protocol!=='http:'||url.hostname!=='127.0.0.1')return 'off';
  const mode=url.searchParams.getAll('map');
  if(!mode.length)return 'yandex';
  if(mode.length!==1)return 'off';
  if(mode[0]==='yandex')return 'yandex';
  if(mode[0]==='tiles-test')return 'mock';
  if(mode[0]==='tiles-error')return 'error';
  return 'off';
}

export function tileRequest({x,y,z}){
  if(![x,y,z].every(Number.isInteger)||z<0||z>20||x<0||y<0||x>=2**z||y>=2**z)
    throw Error('Недопустимый индекс тайла.');
  const {endpoint,lang,l,projection}=tilesConfig;
  // Список разрешённых полей. Не передаём центр, точку встречи и данные карточки.
  return {endpoint,params:{lang,l,projection,x,y,z}};
}

// Зум камеры определяет географию. Уровень PNG определяет только детализацию.
// Для фиксированного экрана бюджет не зависит от положения на границе тайлов.
export function visibleTiles({view,w,h,scale,top,bottom,dpr=1}){
  if(!validPoint(view?.center)||![w,h,scale,top,bottom,view.zoom,dpr].every(Number.isFinite)||
    w<=0||h<=0||scale<1||dpr<=0||view.zoom<0||view.zoom>20)return [];
  const world=tilesConfig.tileSize*scale*2**view.zoom;
  if(!Number.isFinite(world))return [];
  const target=view.zoom+Math.log2(scale*Math.min(2,Math.max(1,dpr)));
  let z=Math.min(tilesConfig.maxSourceZoom,Math.ceil(target-1e-9));
  let size=world/2**z;
  while((Math.ceil(w/size)+1)*(Math.ceil(h/size)+1)>tilesConfig.maxVisible){
    if(z<=Math.floor(view.zoom))return [];
    z--;
    size*=2;
  }
  const n=2**z;
  const [lon,lat]=view.center;
  const left=w/2-(lon+180)/360*n*size;
  const upper=(h+top-bottom)/2-(1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2*n*size;
  const x0=Math.max(0,Math.floor(-left/size)),x1=Math.min(n,Math.ceil((w-left)/size));
  const y0=Math.max(0,Math.floor(-upper/size)),y1=Math.min(n,Math.ceil((h-upper)/size));
  const tiles=[];
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
    tiles.push({x,y,z,id:[z,x,y].join('/'),left:left+x*size,top:upper+y*size,size});
  }
  return tiles;
}

// Округляем обе границы, а не ширину отдельных картинок. Соседи делят
// один физический край. Исходная проекция остаётся непрерывной для клика.
export function tileRect({left,top,size},dpr){
  const snap=v=>Math.round(v*dpr)/dpr;
  const x=snap(left),y=snap(top);
  return {left:x,top:y,width:snap(left+size)-x,height:snap(top+size)-y};
}

// Синтетическая сетка. Никакой географии, картинок провайдера или сохранения на диск.
export function mockTile(request,mode){
  if(mode!=='mock'||request.endpoint!==tilesConfig.endpoint)throw Error('Подложка отключена.');
  const {x,y,z}=request.params;
  tileRequest({x,y,z});
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
    <defs><pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse">
    <path d="M0 32V0H32" fill="none" stroke="#dbe4df"/>
    <circle r="1.5" fill="#b3c7bf"/></pattern></defs>
    <rect width="256" height="256" fill="#edf2ef"/>
    <rect width="256" height="256" fill="url(#grid)"/>
    <path d="M0 256V0H256" fill="none" stroke="#afc4bb"/>
    <path d="M0 6V0H6 M250 0H256V6 M0 250V256H6 M250 256H256V250" fill="none" stroke="#84a99b" stroke-width="2"/>
    <text x="10" y="17" font-size="9" font-family="monospace" fill="#92aba1">${z} · ${x} · ${y}</text>
  </svg>`;
  return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
}

// Один планировщик на вкладку. Суммарный расход проекта этим не контролируется.
// В очередь попадают только ещё не показанные части актуальной области.
export function createTileQueue({clock=()=>performance.now(),wait=setTimeout,cancel=clearTimeout,interval=50}={}){
  let next=0;
  return function schedule(tiles,load,fail){
    const pending=tiles.slice();
    let timer;
    function plan(){
      if(!pending.length)return;
      timer=wait(()=>{
        if(clock()<next){plan();return;}
        next=clock()+interval;
        try{load(pending.shift());}
        catch{fail();return;}
        plan();
      },Math.max(0,Math.ceil(next-clock())));
    }
    plan();
    return ()=>{pending.length=0;cancel(timer);};
  };
}

/* d3-geo 3.1.0 · src/projection/mercator.js · mercatorRaw и обратная проекция.
Copyright 2010-2022 Mike Bostock

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.

*/
const {atan,exp,log,tan}=Math, halfPi=Math.PI/2;
function mercatorRaw(lambda, phi) {
  return [lambda, log(tan((halfPi + phi) / 2))];
}

mercatorRaw.invert = function(x, y) {
  return [x, 2 * atan(exp(y)) - halfPi];
};

// Вход — центр нашей камеры и пиксель DOM в CSS-координатах.
// Ни изображение, ни объекты и подписи на нём в расчёте не участвуют.
export function tilePoint(view,rect,x,y){
  const {left,top,width,height}=rect;
  if(!validPoint(view?.center)||![left,top,width,height,x,y,view.zoom].every(Number.isFinite)||
     view.zoom<8||view.zoom>17||width<=0||height<=0||
     x<left||y<top||x>=left+width||y>=top+height)return null;
  const rad=Math.PI/180,step=2*Math.PI/(tilesConfig.tileSize*2**view.zoom);
  const [cx,cy]=mercatorRaw(view.center[0]*rad,view.center[1]*rad);
  const point=mercatorRaw.invert(cx+(x-left-width/2)*step,cy-(y-top-height/2)*step)
    .map(v=>Number((v/rad).toFixed(6)));
  return validPoint(point)?point:null;
}
