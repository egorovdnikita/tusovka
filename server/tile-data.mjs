import {tileRequest} from '../src/tiles.mjs';

// Разрешена только окрестность Якутска с запасом в пять тайлов у края экрана.
export function localRequest(id){
  const match=/^(\d{1,2})\/(\d{1,6})\/(\d{1,6})$/.exec(id);
  if(!match)return;
  const [z,x,y]=match.slice(1).map(Number);
  const n=2**z;
  const row=lat=>n*(1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2;
  if(id!==[z,x,y].join('/')||z<8||z>17||x>=n||y>=n||
    x<Math.floor(n*(129.1+180)/360)-5||x>Math.floor(n*(130.4+180)/360)+5||
    y<Math.floor(row(62.4))-5||y>Math.floor(row(61.7))+5)return;
  return tileRequest({x,y,z});
}

const tileLimit=512*1024;
export async function readTile(response){
  const type=response.headers.get('content-type')?.split(';')[0].toLowerCase();
  if(response.status!==200||type!=='image/png'||Number(response.headers.get('content-length'))>tileLimit){
    await response.body?.cancel();
    throw Error();
  }
  let length=0;
  const chunks=[];
  for await(const chunk of response.body){
    if((length+=chunk.length)>tileLimit)throw Error();
    chunks.push(chunk);
  }
  const bytes=new Uint8Array(length);
  let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  const view=new DataView(bytes.buffer);
  if(length<45||view.getUint32(0)!==0x89504e47||view.getUint32(4)!==0x0d0a1a0a||
    view.getUint32(8)!==13||view.getUint32(12)!==0x49484452||
    view.getUint32(16)!==256||view.getUint32(20)!==256||
    view.getUint32(length-8)!==0x49454e44||view.getUint32(length-4)!==0xae426082)throw Error();
  return bytes;
}
