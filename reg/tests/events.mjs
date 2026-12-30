import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {existsSync} from 'node:fs';
import {organizerContacts,copyContact,contactForm,telegramAccess,canViewTelegram,validBinding,validTelegramLink,watchTelegramDelivery} from '../src/contact-fields.mjs';

// Повторяем только разрешение общих импортов REG-сборки, не меняя DOM и прод.
const overlay=registerHooks({resolve(specifier,context,next){
  if(context.parentURL?.startsWith(new URL('../src/',import.meta.url).href)&&
    specifier.startsWith('./')&&!existsSync(new URL(specifier,context.parentURL))){
    return next(new URL('../../src/'+specifier.slice(2),import.meta.url).href,context);
  }
  return next(specifier,context);
}});
const {meetingLink,meetingMapLink,mergeMembers,stopState,participantPage,participantTitle,canLeaveMeeting}=await import('../src/event-model.mjs');
const {drawInvitation}=await import('../src/event-poster.mjs');
const {api}=await import('../src/api.mjs');
overlay.deregister();

// Контакты приходят только по запросу. Для копирования не нужен переход в мессенджер.
{
  const whatsapp='+12025550123',telegram='test_contact_one';
  const entries=organizerContacts({whatsapp,telegram,other:'ignored'});
  assert.deepEqual(entries,[
    {kind:'telegram',title:'Telegram',label:'@'+telegram,value:'@'+telegram}
  ]);
  assert.equal(organizerContacts({telegram})[0].value,'@'+telegram);
  assert.deepEqual(organizerContacts({whatsapp,telegram:null}),[]);
  assert.deepEqual(organizerContacts({whatsapp:[whatsapp],telegram:'https://example.com/test_contact_one'}),[]);
  assert.deepEqual(organizerContacts({whatsapp:'tel:'+whatsapp,telegram:'@@'+telegram}),[]);
  const writes=[],clipboard={writeText:async value=>writes.push(value)};
  const env={document:{hidden:false},navigator:{clipboard}}, until=Date.now()+30000;
  for(const {value} of entries)assert.equal(await copyContact(value,until,env),'copied');
  assert.equal(await copyContact('@'+telegram,Date.now(),env),'closed');
  env.document.hidden=true;
  assert.equal(await copyContact('@'+telegram,until,env),'closed');
  assert.deepEqual(writes,['@'+telegram]);
  env.document.hidden=false;
  clipboard.writeText=async()=>{throw Error('blocked');};
  assert.equal(await copyContact('@'+telegram,until,env),'manual');
  delete env.navigator.clipboard;
  assert.equal(await copyContact('@'+telegram,until,env),'manual');
}

// Подмена имени, просроченный код и старые поля не дают публиковать контакты.
const challenge='1'.repeat(64),proof='2'.repeat(64);
const telegram='test_contact_one',expires=Date.now()+60000;
const binding={telegram,proof,expires},verified={binding,confirmed:true};
const linked={telegram,revision:'old'};
const account={contactsEnabled:true,telegramAvailable:true,contacts:linked,user:{id:'owner'},expires};
for(const meeting of [true,false]){
  assert.equal(telegramAccess(account,meeting),'connect');
  for(const disabled of [
    {user:null},{user:{}},{user:null,pendingId:'intro'},{contactsEnabled:false},{telegramAvailable:undefined},
    {telegramAvailable:'true'},{expires:Date.now()},{previousDocuments:true},{checking:true},{error:'offline'}
  ])assert.equal(telegramAccess({...account,...disabled},meeting),null);
}
const paused={...account,telegramAvailable:false};
assert.equal(telegramAccess(paused,true),null);
assert.equal(telegramAccess(paused,false),'unlink');
assert.equal(telegramAccess({...paused,contacts:{}},false),null);
const joined={author:{telegramVerified:true},liked:true,canContact:true};
assert.equal(canViewTelegram(account.user,joined),true);
assert.equal(canViewTelegram(null,joined),false);
for(const disabled of [{liked:false},{canContact:false},{mine:true},{hidden:true},{author:{}},
  {author:{verified:true}},{author:{telegramVerified:'true'}}]){
  assert.equal(canViewTelegram(account.user,{...joined,...disabled}),false);
}
const botUrl='https://t.me/TusovkaTechVerifyBot?start=';
const pairing={challenge,url:botUrl+challenge,expires};
assert.ok(validTelegramLink(pairing));
for(const url of [
  'https://t.me/example_bot?start='+challenge,'https://t.me/TusovkaTechVerifyBot2Bot?start='+challenge,
  pairing.url.replace('https:', 'http:'),pairing.url.replace('t.me/','t.me.example.com/'),
  pairing.url.replace('t.me/','t.me@other.example.com/'),pairing.url.replace('t.me/','t.me:443/'),
  botUrl+proof,pairing.url+'&extra=1',pairing.url+'#extra','javascript:alert(1)'
])assert.ok(!validTelegramLink({...pairing,url}),url);
for(const invalid of [challenge.slice(1),challenge+'0','G'.repeat(64),null]){
  assert.ok(!validTelegramLink({...pairing,challenge:invalid,url:botUrl+invalid}));
}
assert.ok(!validTelegramLink({...pairing,expires:Date.now()}));
// Один запрос за раз, в том числе в фоне. Возврат ускоряет проверку.
{
  const doc=new EventTarget(),finished=[];
  let next,request,total=0;
  const timers={
    setTimeout(fn,ms){assert.equal(next,undefined);return next={fn,ms};},
    clearTimeout(id){if(next===id)next=undefined;}
  };
  function tick(ms){
    assert.equal(next?.ms,ms);
    const {fn}=next;next=undefined;fn();
  }
  function read(signal){
    total++;
    return new Promise((resolve,reject)=>{request={signal,resolve,reject};});
  }
  const start=()=>watchTelegramDelivery({read,expires,doc,timers,finish:state=>finished.push(state)});
  const show=()=>{doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'));};
  doc.hidden=true;
  start();
  assert.equal(total,1);
  request.resolve({state:'waiting'});await Promise.resolve();
  tick(3500);assert.equal(total,2);
  show();assert.equal(total,2);
  request.resolve({state:'waiting'});await Promise.resolve();
  tick(0);assert.equal(total,3);
  request.resolve({state:'waiting'});await Promise.resolve();
  show();assert.equal(total,4);
  request.resolve({state:'accepted'});await Promise.resolve();
  show();assert.equal(total,4);assert.equal(next,undefined);
  const cancel=start();cancel();assert.ok(request.signal.aborted);
  request.resolve({state:'accepted'});await Promise.resolve();
  for(const state of ['failed','missingUsername','unexpected']){
    start();request.resolve({state});await Promise.resolve();
  }
  for(const code of ['telegramExpired','telegramUnavailable','slowDown']){
    start();request.reject({code,status:code==='slowDown'?429:410});await Promise.resolve();
  }
  start();
  for(let i=0;i<3;i++){
    if(i)tick(3500);
    request.reject(Error('offline'));await Promise.resolve();
  }
  assert.equal(next,undefined);
  assert.deepEqual(finished,['accepted','failed','missingUsername','unavailable','expired','unavailable','unavailable','unavailable']);
}
assert.ok(validBinding(binding));
for(const invalid of [{...binding,proof:''},{...binding,expires:Date.now()},{...binding,telegram:'@x'}]){
  assert.ok(!validBinding(invalid));
  const f=contactForm({},{binding:invalid,shareTelegram:true,confirmed:true},true);
  assert.equal(f.ready,false);
  assert.equal(f.payload,undefined);
}
const raw={telegram,whatsapp:'+12025550123',shareWhatsapp:true,saveWhatsapp:true,confirmed:true};
assert.equal(contactForm({},raw).payload,undefined);
assert.equal(contactForm({},raw,true).payload,undefined);
assert.equal(contactForm({},{...raw,shareTelegram:true},true).ready,false);
assert.equal(contactForm({},{binding}).ready,false);
const storedPayload={contactTelegram:telegram,contactRevision:null,contactConsent:'__CONTACTS_VERSION__',telegramProof:proof};
assert.deepEqual(contactForm({},verified).payload,storedPayload);
assert.deepEqual(contactForm(linked,{unlink:true}).payload,{contactTelegram:'',contactRevision:'old'});
assert.equal(contactForm(linked,{confirmed:true},true).payload,undefined);
assert.equal(contactForm(linked,{shareTelegram:true},true).ready,false);
assert.deepEqual(contactForm(linked,{shareTelegram:true,saveTelegram:true,confirmed:true},true).payload,
  {contactTelegram:telegram,contactRevision:'old',contactConsent:'__CONTACTS_VERSION__',saveTelegram:false});
const saveContact={...verified,shareTelegram:true,saveTelegram:true};
const approval={proof,token:'8'.repeat(64)};
for(const invalid of [undefined,{...approval,proof:'0'.repeat(64)},{...approval,token:''}]){
  const form=contactForm({},{...saveContact,approval:invalid},true);
  assert.ok(form.needsEmail&&!form.ready&&!form.payload);
}
assert.deepEqual(contactForm({},{...saveContact,approval},true).payload,
  {...storedPayload,saveTelegram:true,telegramSaveApproval:approval.token});
assert.deepEqual(contactForm({},{...saveContact,approval,saveTelegram:false},true).payload,
  {...storedPayload,saveTelegram:false});
assert.equal(contactForm({},{...saveContact,approval,binding:{...binding,expires:Date.now()}},true).payload,undefined);

const id='a'.repeat(32),user='b'.repeat(32),publicId='c'.repeat(32);
const item={id,listed:true,title:'Вечер игр',place:'У входа',theme:'games',date:'2030-02-11',time:'18:00',
  author:{name:'Участник',emoji:'🐙',publicId},interest:1,liked:false};
const link=meetingLink(item,'https://example.com/other?draft=1#mine');
assert.equal(link,'https://example.com/#meeting-'+id);
for(const fields of [{listed:false},{hidden:true},{snapshot:true},{id:'../draft'},{id:id+'?private=1'}])
  assert.throws(()=>meetingLink({...item,...fields},'https://example.com'));
assert.throws(()=>meetingLink(item,'file:///index.html'));

// Ссылки на 2ГИС формируются без запросов к картам и без закрытых полей.
const withAddress={...item,place:'ул. Белинского, 58/1 #вход? a=1&b=2',entrance:'door-only',floor:'floor-only',room:'room-only'};
const pin={lat:62.0234563,lng:129.7234568};
assert.equal(meetingMapLink({...withAddress,point:pin}),'https://2gis.ru/geo/129.723457,62.023456');
assert.equal(meetingMapLink({...withAddress,place:'Адрес скрыт'}),null);
const lookup=meetingMapLink(withAddress);
assert.equal(lookup,'https://2gis.ru/search/'+encodeURIComponent('Якутск, '+withAddress.place));
assert.equal(meetingMapLink({...withAddress,place:'Якутск, '+withAddress.place}),lookup);
for(const point of [null,{...pin,lng:130},{...pin,extra:'private'}])
  assert.equal(meetingMapLink({...withAddress,point}),lookup);
for(const fields of [{listed:false},{hidden:true},{snapshot:true}])
  assert.equal(meetingMapLink({...withAddress,point:pin,...fields}),null);
assert.equal(meetingMapLink({...item,place:'  '}),null);
assert.equal(new URL(lookup).search+new URL(lookup).hash,'');

const self={publicId:'d'.repeat(32),name:'Я',mine:true};
const rows=mergeMembers(mergeMembers([],[item.author]),[self,{...item.author,name:'Новый',email:'hidden@example.com',id:user}]);
assert.equal(rows.length,2);
assert.equal(rows[0].mine,true);
assert.equal(rows[1].name,'Новый');
// Действие относится только к подтверждённой строке чужого участника.
const blockId='1.'+'a'.repeat(64);
const blockable={...item.author,blockId,blocked:false};
assert.equal(mergeMembers([],[blockable])[0].blockId,blockId);
for(const change of [{mine:true},{blockId:'invalid'},{blocked:undefined}])
  assert.equal(mergeMembers([],[{...blockable,...change}])[0].blockId,undefined);
const blocked=mergeMembers([blockable],[{...blockable,blocked:true}]);
assert.equal(blocked.length,1);
assert.equal(blocked[0].blocked,true);
assert.ok(!('email' in rows[1])&&!('id' in rows[1]));
// Пустая первая страница, ошибка и загрузка не подменяют подтверждённый счётчик.
assert.equal(participantTitle(null),'Участники');
assert.equal(participantTitle(null,true),'Участники');
const blank={interest:0,anonymous:0,liked:false,participants:[],next:null};
assert.equal(participantTitle(participantPage(null,blank)),'Участники · 0');
const members=Array.from({length:35},(_,i)=>({name:'Гость '+i,publicId:String(i).padStart(32,'0')}));
const first={...blank,interest:36,anonymous:1,participants:members.slice(0,30),next:30};
const page=participantPage(null,first);
const photoKey='1.'+'e'.repeat(32);
const withPhoto={...first,participants:[{...members[0],photoKey,avatarMeeting:'old',photo:'private'}]};
const limited=participantPage(null,withPhoto);
for(const field of ['photo','avatarMeeting','photoKey'])assert.ok(!(field in limited.members[0]));
const allowed=participantPage(null,{...withPhoto,participantPhotos:true});
assert.equal(allowed.members[0].photoKey,photoKey);
assert.ok(!('avatarMeeting' in allowed.members[0]));
assert.equal(participantPage(allowed,withPhoto),null);
assert.equal(participantPage(limited,{...withPhoto,participantPhotos:true}),null);
assert.equal(participantTitle(page),'Участники · 36');
assert.equal(page.members.length,30);
assert.equal(participantTitle(page,true),'Участники');
assert.throws(()=>participantPage(page,{...first,interest:null}));
assert.equal(page.next,30);
assert.equal(page.members.length,30);
const last=participantPage(page,{...first,participants:members.slice(29),next:null});
assert.equal(last.members.length,35);
assert.equal(last.next,null);
assert.equal(participantTitle(last),'Участники · 36');
for(const changes of [{interest:35},{anonymous:0},{liked:true}])
  assert.equal(participantPage(page,{...first,...changes}),null);

// Отказ остаётся в меню даже у старого отклика без Telegram. Закрытым карточкам,
// гостю, организатору и уже отказавшемуся участнику действие недоступно.
const now=Date.parse('2030-02-11T17:00:00+09:00');
const member={id:user},going={...item,liked:true};
assert.ok(canLeaveMeeting(member,going,now));
assert.ok(!canViewTelegram(member,going));
assert.ok(canLeaveMeeting(member,{...going,...joined},now));
assert.ok(canViewTelegram(member,{...going,...joined}));
assert.ok(!canLeaveMeeting(null,going,now));
assert.ok(!canLeaveMeeting(member,going,Date.parse('2030-02-12T00:00:00+09:00')));
for(const changes of [{liked:false},{mine:true},{hidden:true},{listed:false}])
  assert.ok(!canLeaveMeeting(member,{...going,...changes},now));
assert.equal(stopState({status:409}),'session');
assert.equal(stopState({status:404}),'missing');
assert.equal(stopState({status:503}),'offline');

// Ни одного запроса в сеть, даже для повтора и отказов.
const originalFetch=globalThis.fetch;
const calls=[];
let response=item,status=200;
globalThis.fetch=async (url,options)=>{
  assert.equal(url,'/board.php');
  assert.equal(options.credentials,'same-origin');
  calls.push(JSON.parse(options.body));
  return Response.json(response,{status});
};
try{
  response={...item,liked:true,interest:2};
  const original=await api.interest(item,true,user);
  await api.interest(item,true,user);
  assert.equal(original.liked,true);
  assert.equal(original.interest,2);
  assert.equal(item.liked,false);
  assert.deepEqual(calls[0],{op:'interest',id,liked:true,participate:true,profileId:user});
  assert.deepEqual(calls[1],calls[0]);
  response=item;
  const left=await api.interest(original,false,user);
  assert.equal(left.interest,1);
  assert.ok(!canLeaveMeeting(member,left,now));
  assert.ok(!canViewTelegram(member,{...joined,...left}));
  assert.deepEqual(calls.at(-1),{op:'interest',id,liked:false,participate:false,profileId:user});
  const oldId='d'.repeat(32);
  const choices={meetings:[{id:oldId,title:'Встреча',date:item.date,time:item.time}],daily:true,leaveOnly:false};
  status=409;response={error:'activeLimit',choices};
  await assert.rejects(api.interest(item,true,user),{code:'activeLimit',status:409,choices});
  status=200;response={...original,previous:{...item,id:oldId}};
  const swapped=await api.interest(item,true,user,oldId);
  assert.deepEqual(calls.at(-1),{op:'interest',id,liked:true,participate:true,profileId:user,replaceId:oldId});
  assert.equal(swapped.previous.id,oldId);
  assert.ok(swapped.liked&&!swapped.previous.liked);
  assert.ok(canLeaveMeeting(member,swapped,now)&&!canLeaveMeeting(member,swapped.previous,now));
  status=429;response={error:'dayLimit'};
  await assert.rejects(api.interest(item,true,user),{code:'dayLimit',status:429,choices:undefined});
  status=409;response={error:'staleInterest'};
  await assert.rejects(api.interest(item,true,user,oldId),{code:'staleInterest',status:409});
  status=200;response=item;
  status=503;response={error:'unavailable'};
  await assert.rejects(api.participants(id,page.next),{status:503});
  assert.equal(page.members.length,30);
  status=200;response={...first,participants:members.slice(30),next:null};
  assert.deepEqual(participantPage(page,await api.participants(id,page.next)),last);
  assert.deepEqual(calls.at(-1),{op:'participants',id,cursor:30});
  response=item;
  response={jpeg:'/9j/2Q=='};
  const preview=await api.participantAvatar({id,photoKey});
  assert.equal(preview.type,'image/jpeg');
  assert.deepEqual([...new Uint8Array(await preview.arrayBuffer())],[255,216,255,217]);
  assert.deepEqual(calls.at(-1),{op:'participantAvatar',id,photoKey});
  response={pixels:'legacy'};
  await assert.rejects(api.participantAvatar({id,photoKey}));
  response=item;
  await api.publicProfile(publicId);
  assert.deepEqual(calls.at(-1),{op:'publicProfile',publicId});
  await api.restoreHidden(user,id);
  assert.deepEqual(calls.at(-1),{op:'restoreHidden',id,profileId:user});
  const ticket={draftId:crypto.randomUUID(),profileId:user};
  const data={title:item.title,place:item.place,date:item.date,time:item.time,listed:true,theme:item.theme,
    community:'svfu',district:'october'};
  const image='data:image/bmp;base64,'+'a'.repeat(72)+'testpixels';
  await assert.rejects(api.save({...data,image},ticket),/обложку/);
  await assert.rejects(api.save({...data,image},{...ticket,approvedCover:image+'changed'}),/обложку/);
  await api.save({...data,image},{...ticket,approvedCover:image});
  assert.equal(calls.at(-1).coverConsent,'__CONTACTS_AGREEMENT__');
  assert.equal(calls.at(-1).pixels,'testpixels');
  await api.save({...data,contact:'private@example.com'},ticket);
  assert.deepEqual(calls.at(-1),{op:'save',...data,...ticket});
  await api.save({...data,district:null},ticket);
  assert.equal(calls.at(-1).district,null);
  await assert.rejects(api.save(data,{draftId:ticket.draftId}));
  response=pairing;
  assert.deepEqual(await api.telegramStart(user),pairing);
  assert.deepEqual(calls.at(-1),{op:'telegramStart',profileId:user,contactConsent:'__CONTACTS_VERSION__'});
  response={state:'waiting'};
  assert.deepEqual(await api.telegramDelivery(user,challenge),response);
  assert.deepEqual(calls.at(-1),{op:'telegramDelivery',profileId:user,challenge});
  await api.telegramCancel(user,challenge);
  assert.deepEqual(calls.at(-1),{op:'telegramCancel',profileId:user,challenge});
  response=binding;
  assert.deepEqual(await api.telegramCheck(user,challenge,'001234'),binding);
  assert.deepEqual(calls.at(-1),{op:'telegramCheck',profileId:user,challenge,code:'001234'});
  status=422;response={error:'telegramCode'};
  await assert.rejects(api.telegramCheck(user,challenge,'001235'),{code:'telegramCode',status:422});
  status=200;response=item;
  const contacts={contactTelegram:'test_user',telegramProof:proof,contactRevision:null,saveTelegram:false};
  await api.save({...data,contactConsent:true},{...ticket,contacts:{...contacts,extra:'discard',contactWhatsapp:'legacy',saveWhatsapp:true}});
  assert.deepEqual(calls.at(-1),{op:'save',...data,...ticket,...contacts,contactConsent:'__CONTACTS_VERSION__'});
  const approvedContacts={...contacts,saveTelegram:true,telegramSaveApproval:approval.token};
  await api.save(data,{...ticket,contacts:approvedContacts});
  assert.deepEqual(calls.at(-1),{op:'save',...data,...ticket,...approvedContacts,contactConsent:'__CONTACTS_VERSION__'});
  await api.contacts(id,user);
  assert.deepEqual(calls.at(-1),{op:'contacts',id,profileId:user});
  await api.revokeContacts(id,user);
  assert.deepEqual(calls.at(-1),{op:'revokeContacts',id,profileId:user});
  await api.showContacts(id,user,'initial','demo_user','rev');
  assert.deepEqual(calls.at(-1),{op:'showContacts',id,profileId:user,visibilityVersion:'initial',
    contactConsent:'__CONTACTS_VERSION__',contactRevision:'rev',contactTelegram:'demo_user'});
  await api.unblockContacts(id,user,blockId);
  assert.deepEqual(calls.at(-1),{op:'unblockContacts',id,profileId:user,member:blockId});
  await api.blockContacts(id,user,blockId);
  assert.deepEqual(calls.at(-1),{op:'blockContacts',id,profileId:user,member:blockId});
  status=403;response={error:'forbidden'};
  await assert.rejects(api.contacts(id,user),{message:'Контакт больше недоступен.'});
  status=429;response={error:'reportLimit'};
  await assert.rejects(api.report(item,'Другое',user),{code:'reportLimit',status:429});
  status=409;response={error:'account'};
  await assert.rejects(api.interest(item,true,user),{code:'account',status:409});
  assert.equal(item.liked,false);
}finally{globalThis.fetch=originalFetch;}

// Проверяем команды отрисовки с реальной QR-матрицей и длинными строками.
const originalPath=globalThis.Path2D;
globalThis.Path2D=class {};
try{
  const hyphenated={...item,title:'За кофе? кто-нибудь'};
  for(const data of [item,hyphenated,{...item,author:{...item.author,telegramVerified:true}},
      {...item,author:{...item.author,telegramVerified:'true'},title:'Ф'.repeat(90),place:'Ш'.repeat(120)},
      {...item,hasDirections:true,entrance:'door-only',floor:'floor-only',room:'room-only'}]){
    const labels=[],cells=[],badges=[],images=[],letter={};
    const ctx={
      scale(){},translate(){},save(){},restore(){},fill(path){if(path instanceof Path2D)badges.push(path);},beginPath(){},roundRect(){},resetTransform(){},
      getTransform:()=>({a:1080/558,e:0,f:0}),
      measureText(text){return {width:Array.from(text).length*parseFloat(this.font.split(' ')[1])*.8};},
      fillText(text,x,y){labels.push({text,x,y});},
      fillRect(...rect){cells.push(rect);},
      drawImage(...args){images.push(args);}
    };
    const canvas={getContext:()=>ctx};
    drawInvitation(canvas,data,link,{letter,rounded:'system-ui',tint:'#fff',verified:'#00f'});
    if(data===hyphenated)assert.ok(labels.some(label=>label.text==='За кофе? кто-'));
    assert.equal(images.length,1);
    const [[image,x,y,w,h]]=images;
    assert.equal(image,letter);
    assert.ok(w>0&&w===h&&x>232&&x+w<=558&&y+h<740);
    assert.deepEqual([canvas.width,canvas.height],[1080,1920]);
    assert.equal(badges.length,0);
    assert.ok(cells.length>200&&cells.every(rect=>rect.every(Number.isInteger)));
    assert.ok(labels.every(label=>label.y>0&&label.y<992));
    const rendered=labels.map(label=>label.text).join('').replaceAll(' ','');
    for(const text of [data.title,data.place,'Тусовка','Открыть встречу по QR-коду',data.time])
      assert.ok(rendered.includes(text.replaceAll(' ','')));
    assert.ok(!rendered.includes(data.author.name)&&!rendered.includes(data.author.emoji));
    assert.ok(!rendered.includes(id)&&!rendered.includes(publicId));
    assert.ok(!/door-only|floor-only|room-only/.test(rendered));
  }
}finally{
  if(originalPath===undefined)delete globalThis.Path2D;else globalThis.Path2D=originalPath;
}
console.log('Проверены участие, повтор, отмена, ошибки, публичные поля, ссылки, компоновка приглашения и QR');

// Координаты передаются только с выбранной точкой, без названий и прочих полей каталога.
{
  const saves=[];
  const ticket={profileId:user,draftId:crypto.randomUUID()};
  const input={title:item.title,place:item.place,listed:true,theme:item.theme,date:item.date,time:item.time,
    community:'svfu',district:'october'};
  const previous=globalThis.fetch;
  globalThis.fetch=async(url,options)=>{
    assert.equal(url,'/board.php');
    const body=JSON.parse(options.body);
    saves.push(body);
    assert.equal(options.cache,'no-store');
    if(body.op==='directions'){
      assert.ok(options.signal instanceof AbortSignal);
      return body.profileId===user?Response.json({entrance:'door-only',floor:'0',room:'room-only'}):
        Response.json({error:'forbidden'},{status:403});
    }
    return Response.json({...item,point:body.point??null,hasDirections:!!body.entrance});
  };
  try{
    await api.save(input,ticket);
    await api.save({...input,point:null},{...ticket,room:'private',entrance:'unused'});
    assert.deepEqual(saves[0],{op:'save',...input,...ticket});
    assert.deepEqual(saves[1],saves[0]);
    const result=await api.save({...input,point:{lng:129.7234568,lat:62.1234562}},ticket);
    const point={lat:62.123456,lng:129.723457};
    assert.deepEqual(saves[2],{op:'save',...input,...ticket,point});
    assert.deepEqual(result.point,point);
    await api.save({...input,point},ticket);
    assert.deepEqual(saves[3],saves[2]);
    await assert.rejects(api.save({...input,point:{...point,extra:'private'}},ticket));
    await assert.rejects(api.save({...input,point:{...point,lng:130}},ticket));
    for(const fields of [{entrance:0},{floor:'1'.repeat(13)},{room:'1'.repeat(41)}])
      await assert.rejects(api.save({...input,...fields},ticket));
    assert.equal(saves.length,4);
    const details={entrance:'door-only',floor:'0',room:'room-only'};
    const saved=await api.save({...input,point,...details,room:' room-only '},ticket);
    assert.deepEqual(saves.at(-1),{op:'save',...input,...ticket,point,...details});
    assert.equal(saved.hasDirections,true);
    for(const key of Object.keys(details))assert.ok(!(key in saved));
    await api.save({...input,entrance:' ',floor:'   ',room:''},ticket);
    assert.deepEqual(saves.at(-1),saves[0]);
    assert.deepEqual(await api.directions(id,user,new AbortController().signal),details);
    assert.deepEqual(saves.at(-1),{op:'directions',id,profileId:user});
    await assert.rejects(api.directions(id,publicId),{code:'forbidden',status:403});
    await api.interest({...saved,...details},false,user);
    assert.deepEqual(saves.at(-1),{op:'interest',id,liked:false,participate:false,profileId:user});
  }finally{globalThis.fetch=previous;}
}
console.log('Проверены координаты, повтор, совместимость без точки и отдельный запрос закрытых данных');
