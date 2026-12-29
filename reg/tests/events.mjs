import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {existsSync} from 'node:fs';
import {meetingLink,mergeMembers,stopState} from '../src/event-model.mjs';

// Повторяем только разрешение общих импортов REG-сборки, не меняя DOM и прод.
const overlay=registerHooks({resolve(specifier,context,next){
  if(context.parentURL?.startsWith(new URL('../src/',import.meta.url).href)&&
    specifier.startsWith('./')&&!existsSync(new URL(specifier,context.parentURL))){
    return next(new URL('../../src/'+specifier.slice(2),import.meta.url).href,context);
  }
  return next(specifier,context);
}});
const {drawInvitation}=await import('../src/event-poster.mjs');
const {api}=await import('../src/api.mjs');
overlay.deregister();

const id='a'.repeat(32),user='b'.repeat(32),publicId='c'.repeat(32);
const item={id,listed:true,title:'Вечер игр',place:'У входа',theme:'games',date:'2030-02-11',time:'18:00',
  author:{name:'Участник',emoji:'🐙',publicId},interest:1,liked:false};
const link=meetingLink(item,'https://example.com/other?draft=1#mine');
assert.equal(link,'https://example.com/#meeting-'+id);
for(const fields of [{listed:false},{hidden:true},{snapshot:true},{id:'../draft'},{id:id+'?private=1'}])
  assert.throws(()=>meetingLink({...item,...fields},'https://example.com'));
assert.throws(()=>meetingLink(item,'file:///index.html'));
const self={publicId:'d'.repeat(32),name:'Я',mine:true};
const rows=mergeMembers(mergeMembers([],[item.author]),[self,{...item.author,name:'Новый',email:'hidden@example.com',id:user}]);
assert.equal(rows.length,2);
assert.equal(rows[0].mine,true);
assert.equal(rows[1].name,'Новый');
assert.ok(!('email' in rows[1])&&!('id' in rows[1]));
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
  await api.interest(original,false,user);
  assert.deepEqual(calls.at(-1),{op:'interest',id,liked:false,participate:false,profileId:user});
  await api.participants(id,30);
  assert.deepEqual(calls.at(-1),{op:'participants',id,cursor:30});
  await api.publicProfile(publicId);
  assert.deepEqual(calls.at(-1),{op:'publicProfile',publicId});
  await api.restoreHidden(user,id);
  assert.deepEqual(calls.at(-1),{op:'restoreHidden',id,profileId:user});
  const ticket={draftId:crypto.randomUUID(),profileId:user};
  const data={title:item.title,place:item.place,date:item.date,time:item.time,listed:true,theme:item.theme,
    community:'svfu',district:'october'};
  await api.save({...data,contact:'private@example.com'},ticket);
  assert.deepEqual(calls.at(-1),{op:'save',...data,...ticket});
  await api.save({...data,district:null},ticket);
  assert.equal(calls.at(-1).district,null);
  await assert.rejects(api.save(data,{draftId:ticket.draftId}));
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
  for(const data of [item,{...item,title:'Ф'.repeat(90),place:'Ш'.repeat(120)}]){
    const labels=[],cells=[];
    const ctx={
      scale(){},translate(){},save(){},restore(){},fill(){},beginPath(){},roundRect(){},resetTransform(){},
      getTransform:()=>({a:1080/558,e:0,f:0}),
      measureText(text){return {width:Array.from(text).length*parseFloat(this.font.split(' ')[1])*.8};},
      fillText(text,x,y){labels.push({text,x,y});},
      fillRect(...rect){cells.push(rect);}
    };
    const canvas={getContext:()=>ctx};
    drawInvitation(canvas,data,link,{rounded:'system-ui',tint:'#fff',verified:'#00f'});
    assert.deepEqual([canvas.width,canvas.height],[1080,1920]);
    assert.ok(cells.length>200&&cells.every(rect=>rect.every(Number.isInteger)));
    assert.ok(labels.every(label=>label.y>0&&label.y<992));
    const rendered=labels.map(label=>label.text).join('').replaceAll(' ','');
    for(const text of [data.title,data.place,data.author.name,'Тусовка','Открыть встречу по QR',data.time])
      assert.ok(rendered.includes(text.replaceAll(' ','')));
    assert.ok(!rendered.includes(id)&&!rendered.includes(publicId));
  }
}finally{
  if(originalPath===undefined)delete globalThis.Path2D;else globalThis.Path2D=originalPath;
}
console.log('Проверены участие, повтор, отмена, ошибки, публичные поля, ссылки, компоновка приглашения и QR');
