import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

// Ни настоящего браузера, ни сети, ни регистрации устройства.
const read=file=>readFileSync(new URL('../pwa/'+file,import.meta.url));
const manifest=JSON.parse(read('manifest.webmanifest'));
const logo=read('favicon.svg');
assert.match(logo.toString(),/viewBox="0 0 96 96"/);
assert.match(logo.toString(),/fill="#0195FF"/);
assert.doesNotMatch(logo.toString(),/<script|<image|href=|<rect/i);
const ico=read('favicon.ico');
assert.equal(ico.readUInt16LE(2),1);
assert.equal(ico.readUInt16LE(4),4);
for(const [i,size] of [16,32,48,96].entries()){
  const row=6+i*16;
  const start=ico.readUInt32LE(row+12);
  const png=ico.subarray(start,start+ico.readUInt32LE(row+8));
  assert.equal(ico[row],size);
  assert.equal(ico[row+1],size);
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16),size);
  assert.equal(png.readUInt32BE(20),size);
}
for(const page of ['web/index.html','web/credits.html','requisites-contacts.html']){
  const html=readFileSync('.data/reg/'+page,'utf8');
  for(const file of ['favicon.svg','favicon.ico','apple-touch-icon.png']){
    assert.equal(html.split('href="/'+file+'?v=2"').length,2);
  }
  if(page==='web/index.html')assert.ok(html.includes('href="/manifest.webmanifest?v=2"'));
}
// Робот получает карточку прямо в HTML, без выполнения клиентского кода.
const head=readFileSync('.data/reg/web/index.html','utf8').split('</head>')[0];
function meta(key){
  const attr=key.startsWith('og:')?'property':'name';
  const tags=[...head.matchAll(/<meta (name|property)="([^"]+)" content="([^"]+)">/g)]
    .filter(m=>m[1]===attr&&m[2]===key);
  assert.equal(tags.length,1,key);
  return tags[0][3];
}
assert.equal(meta('og:url'),process.env.REG_ORIGIN+'/');
assert.equal(meta('og:image'),meta('og:url')+'social-v1.jpg');
assert.equal(meta('og:image:type'),'image/jpeg');
assert.equal(meta('og:image:width'),'900');
assert.equal(meta('og:image:height'),'600');
assert.match(meta('og:title'),/Тусовка.*Якутска/);
assert.match(meta('og:description'),/встречу/);
assert.equal(meta('description'),meta('og:description'));
assert.equal(meta('twitter:card'),'summary_large_image');
for(const field of ['title','description','image','image:alt']){
  assert.equal(meta('twitter:'+field),meta('og:'+field));
}
assert.equal(manifest.name,'Тусовка');
assert.equal(manifest.start_url,'/');
assert.equal(manifest.scope,'/');
assert.equal(manifest.display,'standalone');
for(const size of [192,512]){
  assert.ok(manifest.icons.some(icon=>icon.src==='/icon-'+size+'.png?v=2'&&icon.sizes===size+'x'+size&&
    icon.type==='image/png'&&(!icon.purpose||icon.purpose==='any')));
}
for(const [file,size] of [['icon-192.png',192],['icon-512.png',512],['apple-touch-icon.png',180]]){
  const png=read(file);
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16),size);
  assert.equal(png.readUInt32BE(20),size);
}
const origin='https://example.com';
let online=true,opened,windows=[],pushed,focused,network=0;
const handlers={};
const self={
  location:{origin},
  addEventListener:(type,handler)=>{handlers[type]=handler;},
  clients:{matchAll:async()=>windows,openWindow:async url=>{opened=url;}},
  registration:{showNotification:async (title,options)=>{pushed={title,...options};}}
};
const actual=new Response('online');
runInNewContext(read('app-sw.js').toString().replace('__FAVICON_SVG__',logo.toString('base64')),{self,URL,Response,fetch:async(request,options)=>{
  network++;
  assert.equal(options.cache,'no-store');
  if(!online)throw Error('offline');
  return actual;
}});
function navigate(path,method='GET',mode='navigate'){
  let reply;
  handlers.fetch({request:{url:new URL(path,origin).href,method,mode},respondWith(value){reply=value;}});
  return reply;
}
for(const args of [['/auth-api/session','POST'],['/board.php','POST'],['/board.php'],['/?admin=1'],
  ['/index.html?preview=1'],['/requisites.html'],['/','POST'],['/','GET','cors'],['https://other.example.com/']]){
  assert.equal(navigate(...args),undefined);
}
assert.equal(network,0);
assert.equal(await navigate('/'),actual);
online=false;
for(const path of ['/','/index.html']){
  const response=await navigate(path);
  assert.equal(response.status,503);
  assert.equal(response.headers.get('Cache-Control'),'no-store');
  const body=await response.text();
  assert.match(body,/Нет сети/);
  assert.ok(body.includes('data:image/svg+xml;base64,'+logo.toString('base64')));
  assert.doesNotMatch(body,/<(?:script|form)|online|auth-api|board\.php/i);
}
function dispatch(type,event){
  let pending;
  handlers[type]({...event,waitUntil(value){pending=value;}});
  assert.ok(pending);
  return pending;
}
await dispatch('push',{data:new Proxy({},{get(){throw Error('Не читаем содержимое push');}})});
assert.equal(pushed.title,'Тусовка');
assert.equal(pushed.icon,'/icon-192.png?v=2');
assert.equal(pushed.body,'В твоих встречах есть обновления');
const target=origin+'/#notifications';
const notification={close(){}};
windows=[{url:origin+'/#create',focus(){throw Error('Нельзя прерывать ввод');}}];
await dispatch('notificationclick',{notification});
assert.equal(opened,target);
opened=null;
windows.push({url:target,focus:async()=>{focused=true;}});
await dispatch('notificationclick',{notification});
assert.equal(focused,true);
assert.equal(opened,null);
console.log('PWA: значки, манифест, офлайн-заглушка, безопасное уведомление и переход проверены.');
