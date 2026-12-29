import {openSync,readSync,writeFileSync} from 'node:fs';
import {inflateSync} from 'node:zlib';
const fd=openSync('regional.pbf','r');
function read(n){
 const b=Buffer.allocUnsafe(n),got=readSync(fd,b,0,n,null);
 if(!got)return null;if(got!==n)throw Error('truncated');return b
}
class Input{
 constructor(b){this.b=b;this.i=0}
 num(){let a=0,m=1;for(;;){const c=this.b[this.i++];if(c===undefined||m>2**64)throw Error('end');a+=m*(c&127);if(c<128)return a;m*=128}}
 zig(){const n=this.num();return n%2?-(n+1)/2:n/2}
 span(){const len=this.num();const b=this.b.subarray(this.i,this.i+len);this.i+=len;return b}
 fields(){const out=[];while(this.i<this.b.length){const tag=this.num();if((tag&7)!==0&&(tag&7)!==2)throw Error('type');const id=tag>>3; (out[id]??=[]).push((tag&7)?this.span():this.num())}return out}
}
const fields=b=>new Input(b).fields(), values=(b)=>{let i=new Input(b),a=[];while(i.i<b.length)a.push(i.num());return a};
const nodes=new Map(),ways=new Map(),points=[],relations=[];
const allowed=new Set('name name:ru addr:street addr:housenumber addr:place addr:city highway amenity shop leisure landuse natural water waterway tourism public_transport place building admin_level boundary railway historic man_made type sport'.split(' '));
function tags(t,keys,vs){
 const obj={};for(let i=0;i<keys.length;i++){const k=t[keys[i]];if(allowed.has(k))obj[k]=t[vs[i]]}return obj
}
let count=0,stamp,last=0;
while(true){
 const l=read(4);if(!l)break;
 const h=fields(read(l.readUInt32BE())),blob=fields(read(h[3][0])),b=fields(blob[1]?.[0]??inflateSync(blob[3][0]));
 if(h[1][0].toString()==='OSMHeader'){stamp=b[32]?.[0];console.log('source',stamp);continue}
 if(b[17]?.[0]&&b[17][0]!==100||b[19]?.[0]||b[20]?.[0])throw Error('scale');
 const table=fields(b[1][0])[1].map(x=>x.toString());
 for(const group of b[2]){
   const g=fields(group);if(g[1])throw Error('non-dense');
   if(g[2]){
     const f=fields(g[2][0]),ids=new Input(f[1][0]),ys=new Input(f[8][0]),xs=new Input(f[9][0]),kt=new Input(f[10]?.[0]??[]);
     let id=0,x=0,y=0;
     while(ids.i<ids.b.length){
       id+=ids.zig(); x+=xs.zig();y+=ys.zig();
       const local=x>1293200000&&x<1300500000&&y>617300000&&y<623100000;
       if(local)nodes.set(id,[x/1e7,y/1e7]);
       if(kt.i<kt.b.length){
         let k=kt.num(),o;
         while(k){
           const v=kt.num();
           if(local&&allowed.has(table[k]))(o??={})[table[k]]=table[v];
           k=kt.num();
         }
         if(o&&(o.name||o['name:ru']||o['addr:housenumber']))points.push([nodes.get(id),o]);
       }
     }
   }
   if(g[3])for(const w of g[3]){
     const f=fields(w),ref=new Input(f[8][0]);let id=0,arr;
     while(ref.i<ref.b.length){
       id+=ref.zig();if(nodes.has(id))(arr??=[]).push(nodes.get(id))
     }
     if(!arr)continue;
     const o=f[2]?tags(table,values(f[2][0]),values(f[3][0])):{};
     ways.set(f[1][0],[arr,o]);
   }
   if(g[4])for(const r of g[4]){
     const f=fields(r);if(!f[9])continue;
     const ref=new Input(f[9][0]),types=new Input(f[10][0]),roles=new Input(f[8][0]);let id=0,arr;
     while(ref.i<ref.b.length){id+=ref.zig();const ty=types.num(),role=table[roles.num()];if(ty===1&&ways.has(id))(arr??=[]).push([id,role])}
     if(arr&&f[2]){
       const o=tags(table,values(f[2][0]),values(f[3][0]));
       if(o.boundary||o.water||o.natural||o.leisure||o['addr:housenumber']||o.place||o.highway||o.amenity||o.shop||o.landuse)relations.push([arr,o])
     }
   }
 }
 if(++count%1400===0)console.log(count,nodes.size,ways.size);
}
console.log('done',count,nodes.size,ways.size,relations.length,points.length);
writeFileSync('source.json',JSON.stringify({stamp,points,ways:[...ways],relations}));
