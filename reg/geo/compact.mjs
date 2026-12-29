import fs from 'node:fs';
import {gzipSync} from 'node:zlib';
const {ways,points,relations,stamp}=JSON.parse(fs.readFileSync('source.json'));
const wayMap=new Map(ways),streets=new Map(),pois=new Map(),addresses=new Map(),regions={};
const district={'Гагаринский':'gagarin','Губинский':'gubin','Автодорожный':'auto','Строительный':'stroitel','Сайсарский':'saysar','Центральный':'center','Октябрьский':'october','Промышленный':'industry'};
function join(refs,role='outer'){
 const pool=refs.filter(([id,r])=>r===role).map(([id])=>wayMap.get(id)[0].slice()),lines=[];
 while(pool.length){
   let a=pool.pop();
   while(a[0]!==a.at(-1)){
     const match=pool.findIndex(b=>[b[0],b.at(-1)].some(p=>String(p)===String(a.at(-1))||String(p)===String(a[0])));
     if(match<0)break;
     let [b]=pool.splice(match,1);
     if(String(a.at(-1))!==String(b[0])&&String(a.at(-1))!==String(b.at(-1)))a.reverse();
     if(String(a.at(-1))!==String(b[0]))b.reverse();
     a.push(...b.slice(1));
   }
   lines.push(a);
 }
 return lines
}
function inside([x,y],path){
 let ok=false;
 for(let i=0,j=path.length-1;i<path.length;j=i++){
   const [ax,ay]=path[i],[bx,by]=path[j];
   if((ay>y)!==(by>y)&&x<ax+(bx-ax)*(y-ay)/(by-ay))ok=!ok;
 }
 return ok;
}
const coord=([x,y])=>[Math.round((x-129.7)*1e5),Math.round((y-62.03)*1e5)];
const city=join(relations.find(([refs,t])=>t.place==='city'&&t.name==='Якутск')[0])[0];
for(const [refs,t] of relations){
 const id=district[t.name?.split(' ')[0]];
 if(id&&t.admin_level==='9'){
  let rings=join(refs);
  if(rings.some(a=>String(a[0])!==String(a.at(-1))))throw Error('unclosed');
  regions[id]=rings.map(a=>a.map(coord));
 }
}
const safe=s=>typeof s==='string'&&s.length<=95&&!/[@<>]|https?:|[0-9]{7,}|(?:\d[\s()\-]*){10}/iu.test(s)?s.trim():'';
function label(p,t){
 if(t['addr:city']&&t['addr:city']!=='Якутск'||!inside(p,city))return;
 const name=safe(t['name:ru']||t.name),st=safe(t['addr:street']||t['addr:place']),num=safe(t['addr:housenumber']);
 const [x,y]=coord(p);
 if(st&&num&&num.length<=19&&/^[\da-zа-яё/ -]+$/iu.test(num))addresses.set([st,num,x,y].join(),[st,num,x,y]);
 if(name&&(t.shop||t.tourism||t.leisure||t.amenity||t.historic||t.public_transport||['square','suburb','neighbourhood'].includes(t.place)||t.natural==='water'||['university','college','public','retail','school','mall','stadium'].includes(t.building))){
   if(/(?:исправительная колония|воинская часть|следственный изолятор)/iu.test(name))return;
   pois.set([name,x,y].join(),[name,st&&num?st+', '+num:st,x,y]);
 }
}
const groups=Array.from({length:8},()=>[]);
function add(path,layer,name=''){
 if(path.length<2||!path.some(([x,y])=>x>129.47&&x<129.89&&y>61.89&&y<62.21))return;
 let a=[],last=[0,0];
 for(const pt of path){const p=coord(pt),x=p[0]-last[0],y=p[1]-last[1];if(!a.length||x||y)a.push(x,y);last=p}
 if(a.length>=4)groups[layer].push([name,...a]);
}
function center(path){
 const p=path.map(e=>e[0]),q=path.map(e=>e[1]);
 return [(Math.min(...p)+Math.max(...p))/2,(Math.min(...q)+Math.max(...q))/2];
}
for(const [id,[a,t]] of ways){
 if(!a.length)continue;
 const loc=center(a),name=safe(t['name:ru']||t.name);
 if(name||t['addr:housenumber'])label(loc,t);
 if(t.building&&t.building!=='no')add(a,2);
 else if(t.natural==='water'||t.water)add(a,0);
 else if(/^(park|garden|pitch|nature_reserve)$/.test(t.leisure)||/^(wood|scrub|grassland)$/.test(t.natural)||/^(forest|grass|recreation_ground|meadow|village_green)$/.test(t.landuse))add(a,1);
 else if(t.highway){
   const cat=/^(trunk|primary)/.test(t.highway)?7:/^(secondary|tertiary)/.test(t.highway)?6:
     /^(residential|living_street|unclassified|pedestrian)$/.test(t.highway)?5:t.highway==='service'?4:3;
   if(name&&cat>=5&&inside(loc,city)){
     const length=a.slice(1).reduce((s,[x,y],i)=>s+Math.hypot((x-a[i][0])*52260,(y-a[i][1])*111320),0);
     if((streets.get(name)?.length||0)<length)streets.set(name,{length,point:coord(a[Math.floor(a.length/2)])});
   }
   add(a,cat,name);
 }
}
for(const [p,t] of points)label(p,t);
for(const [refs,t] of relations){
 if(t.natural==='water'||t.water||t.leisure==='park'){
   for(const line of join(refs))add(line,t.leisure==='park'?1:0);
   if(t.natural==='water')for(const line of join(refs,'inner'))add(line,1);
 }
}
function save(name,data){
 const json=JSON.stringify(data);
 const zipped=gzipSync(json,{level:9});
 fs.writeFileSync('../../reg/geo/'+name+'.json.gz',zipped);
 console.log(name,json.length,zipped.length);
}
const sorted=map=>[...map.values()].sort((a,b)=>a[0].localeCompare(b[0],'ru')||a[1].localeCompare(b[1],'ru',{numeric:true}));
console.log(groups.map(a=>a.length),Object.keys(regions),streets.size,addresses.size,pois.size);
save('catalog',{stamp,city:city.map(coord),regions,roads:[...streets].map(([name,p])=>[name,...p.point]),houses:sorted(addresses),places:sorted(pois)});
save('map',groups);
