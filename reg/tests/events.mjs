import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {existsSync} from 'node:fs';

// Повторяем только разрешение общих импортов REG-сборки, не меняя DOM и прод.
const overlay=registerHooks({resolve(specifier,context,next){
  if(context.parentURL?.startsWith(new URL('../src/',import.meta.url).href)&&
    specifier.startsWith('./')&&!existsSync(new URL(specifier,context.parentURL))){
    return next(new URL('../../src/'+specifier.slice(2),import.meta.url).href,context);
  }
  return next(specifier,context);
}});
const {meetingLink,meetingMapLink,mergeMembers,stopState,participantAccess,participantPage,participantTitle,canLeaveMeeting}=await import('../src/event-model.mjs');
const {api}=await import('../src/api.mjs');
overlay.deregister();

const id='a'.repeat(32),user='b'.repeat(32),publicId='c'.repeat(32);
const item={id,listed:true,title:'Вечер игр',place:'У входа',theme:'games',date:'2030-02-11',time:'18:00',
  author:{name:'Участник',emoji:'🐙',publicId},interest:1,liked:false};
const viewer={id:user};
const joined={...item,liked:true,participating:true};
assert.equal(participantAccess(joined,null,false),'guest');
assert.equal(participantAccess(item,viewer,false),'available');
assert.equal(participantAccess(item,viewer,false,true),'left');
assert.equal(participantAccess(joined,viewer,false,true),'inside');
assert.equal(participantAccess({...item,liked:true},viewer,false),'available');
assert.equal(participantAccess({...joined,author:{}},viewer,false),'restricted');
assert.equal(participantAccess({...joined,reported:true},viewer,false),'reported');
assert.equal(participantAccess({...item,mine:true},viewer,false),'inside');
assert.equal(participantAccess(joined,viewer,true),'ended');
assert.equal(participantAccess({...joined,hidden:true},viewer,false),null);
assert.equal(canLeaveMeeting(viewer,joined,Date.parse('2030-02-11T18:30:00+09:00')),false);
const link=meetingLink(item,'https://example.com/other?draft=1#mine');
assert.equal(link,'https://example.com/#meeting-'+id);
for(const fields of [{listed:false},{hidden:true},{snapshot:true},{id:'../draft'},{id:id+'?private=1'}])
  assert.throws(()=>meetingLink({...item,...fields},'https://example.com'));
assert.throws(()=>meetingLink(item,'file:///index.html'));

// Ссылки на 2ГИС формируются без запросов к картам и без закрытых полей.
const withAddress={...item,landmark:'landmark-private',place:'ул. Белинского, 58/1 #вход? a=1&b=2',entrance:'door-only',floor:'floor-only',room:'room-only'};
const pin={lat:62.0234563,lng:129.7234568};
assert.equal(meetingMapLink({...withAddress,point:pin}),'https://2gis.ru/geo/129.723457,62.023456');
assert.equal(meetingMapLink({...withAddress,place:'Адрес скрыт'}),null);
const lookup=meetingMapLink(withAddress);
assert.ok(!lookup.includes('landmark-private'));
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
assert.ok(!('photoKey' in allowed.members[0]));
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
assert.ok(canLeaveMeeting(member,{...going,participating:true},now));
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
  response={error:'distinctLimit'};
  await assert.rejects(api.interest(item,true,user),{code:'distinctLimit',status:429,choices:undefined});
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
  assert.equal(api.participantAvatar,undefined);
  assert.equal(api.cover,undefined);
  response=item;
  await api.publicProfile(publicId);
  assert.deepEqual(calls.at(-1),{op:'publicProfile',publicId});
  await api.restoreHidden(user,id);
  assert.deepEqual(calls.at(-1),{op:'restoreHidden',id,profileId:user});
  const ticket={draftId:crypto.randomUUID(),profileId:user};
  const data={title:item.title,place:item.place,date:item.date,time:item.time,listed:true,theme:item.theme,
    community:'svfu',district:'october'};
  const image='data:image/bmp;base64,'+'a'.repeat(72)+'testpixels';
  const signature={name:'Лис',emoji:'🦊',avatarColor:'mint',statusEmoji:'🌿'};
  const author={...signature,photoRevision:2,publicId};
  for(const publicSignature of [undefined,false,1,'true']){
    await api.save({...data,author,image,publicSignature},ticket);
    assert.deepEqual(calls.at(-1),{op:'save',...data,...ticket});
  }
  await api.save({...data,image,author,publicSignature:true},ticket);
  assert.deepEqual(calls.at(-1),{op:'save',...data,...ticket,signature,publicSignature:true});
  const stamp='f'.repeat(32),withAvatar={...author,portraitStamp:stamp,portrait:image};
  await api.save({...data,author:withAvatar,publicSignature:true},ticket);
  assert.deepEqual(calls.at(-1),{op:'save',...data,...ticket,signature,publicSignature:true});
  await api.save({...data,author:withAvatar,publicSignature:false,approvedAvatar:stamp},ticket);
  assert.deepEqual(calls.at(-1),{op:'save',...data,...ticket});
  await assert.rejects(api.save({...data,author:withAvatar,publicSignature:true,approvedAvatar:'a'.repeat(32)},ticket),{code:'changed'});
  const grant={portraitStamp:stamp,publicAvatarConsent:'avatar-v1'};
  await api.save({...data,author:withAvatar,publicSignature:true,approvedAvatar:stamp},ticket);
  assert.deepEqual(calls.at(-1),{op:'save',...data,...ticket,signature,publicSignature:true,...grant});
  await api.setPublicAvatar(user,id,stamp);
  assert.deepEqual(calls.at(-1),{op:'setPublicAvatar',profileId:user,id,...grant});
  await api.hideSignature(user,id);
  assert.deepEqual(calls.at(-1),{op:'hideSignature',profileId:user,id});
  await api.save({...data,contact:'private@example.com'},ticket);
  assert.deepEqual(calls.at(-1),{op:'save',...data,...ticket});
  await api.save({...data,district:null},ticket);
  assert.equal(calls.at(-1).district,null);
  await assert.rejects(api.save(data,{draftId:ticket.draftId}));
  for(const key of ['contacts','showContacts','revokeContacts','telegramStart','telegramDelivery','telegramCheck','telegramCancel'])
    assert.equal(typeof api[key],'function');
  await api.save({...data,landmark:'У фонтана',contactTelegram:'ignored'},{...ticket,contacts:{telegramProof:'ignored'}});
  assert.deepEqual(calls.at(-1),{op:'save',...data,...ticket,landmark:'У фонтана'});
  await api.unblockContacts(id,user,blockId);
  assert.deepEqual(calls.at(-1),{op:'unblockContacts',id,profileId:user,member:blockId});
  await api.blockContacts(id,user,blockId);
  assert.deepEqual(calls.at(-1),{op:'blockContacts',id,profileId:user,member:blockId});
  status=403;response={error:'forbidden'};
  status=429;response={error:'reportLimit'};
  await assert.rejects(api.report(item,'Другое',user),{code:'reportLimit',status:429});
  status=409;response={error:'account'};
  await assert.rejects(api.interest(item,true,user),{code:'account',status:409});
  assert.equal(item.liked,false);
}finally{globalThis.fetch=originalFetch;}

console.log('Проверены участие, повтор, отмена, ошибки, публичные поля и ссылки');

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
