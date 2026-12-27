import {test} from 'node:test';
import assert from 'node:assert/strict';
import {watchRefresh} from '../src/refresh.mjs';

const flush=()=>new Promise(resolve=>setImmediate(resolve));
const event=(target,name)=>target.dispatchEvent(new Event(name));
function scenario(t,{hidden=false,online=true,read,detail=false,onIdle}={}){
  t.mock.timers.enable({apis:['Date','setTimeout'],now:100000});
  const doc=Object.assign(new EventTarget(),{hidden});
  const win=Object.assign(new EventTarget(),{navigator:{onLine:online}});
  const calls=[],errors=[];
  let items;
  const watcher=watchRefresh({win,doc,detail,onIdle,
    async read(signal,stamp){
      calls.push({signal,stamp,at:Date.now()});
      return read?read(calls.length):{items:[calls.length],stamp:'page'};
    },
    onData:value=>items=value,
    onClear:()=>items=undefined,
    onError:error=>{items=undefined;errors.push(error);}
  });
  t.after(()=>watcher.stop());
  return {calls,errors,watcher,show:()=>items,fire:name=>event(win,name),
    hide(value){doc.hidden=value;event(doc,'visibilitychange');},
    async advance(ms){t.mock.timers.tick(ms);await flush();}
  };
}

test('Сутки без переключений · 289 чтений на вкладку, 4 за первые 15 минут',async t=>{
  const s=scenario(t);
  await flush();
  for(let i=1;i<1440;i++){
    await s.advance(60000);
    if(i===14)assert.equal(s.calls.length,4);
  }
  assert.equal(s.calls.length,289);
  assert.equal(s.calls.length*20,5780);
  assert.deepEqual(s.calls.slice(0,4).map(v=>v.at-100000),[0,60000,360000,660000]);
  assert.equal(s.calls.at(-1).stamp,'page');
});

test('Скрытая вкладка, офлайн, возврат из истории и повторные события не дублируют чтение',async t=>{
  const s=scenario(t,{hidden:true});
  s.fire('focus');s.fire('pageshow');
  await s.advance(86400000);
  assert.equal(s.calls.length,0);
  s.fire('offline');s.hide(false);s.watcher.refresh();
  assert.equal(s.calls.length,0);
  s.fire('online');s.fire('focus');s.fire('pageshow');
  await flush();
  assert.deepEqual(s.show(),[1]);
  s.fire('focus');s.hide(false);
  await s.advance(59999);
  assert.equal(s.calls.length,1);
  s.fire('pagehide');s.fire('focus');
  assert.equal(s.show(),undefined);
  await s.advance(600000);
  assert.equal(s.calls.length,1);
  s.fire('pageshow');s.fire('focus');
  await flush();
  assert.equal(s.calls[1].stamp,undefined);
  assert.deepEqual(s.show(),[2]);
  s.fire('offline');s.fire('focus');
  assert.equal(s.show(),undefined);
  await s.advance(600000);
  s.fire('online');s.fire('online');
  await flush();
  assert.deepEqual(s.show(),[3]);
  s.watcher.stop();s.fire('focus');s.hide(false);s.watcher.refresh();
  await s.advance(600000);
  assert.equal(s.calls.length,3);
});

test('Старые ответы после скрытия и сохранения не возвращают отозванные карточки',async t=>{
  const pending=[];
  const s=scenario(t,{read:()=>new Promise(resolve=>pending.push(resolve))});
  await s.advance(600000);
  s.fire('focus');s.watcher.refresh();
  assert.equal(pending.length,1);
  s.hide(true);
  assert.ok(s.calls[0].signal.aborted);
  s.hide(false);
  pending[1]({items:['новые']});await flush();
  pending[0]({items:['старые']});await flush();
  assert.deepEqual(s.show(),['новые']);
  s.watcher.refresh();s.watcher.refresh();
  await s.advance(1000);
  assert.equal(pending.length,3);
  s.watcher.invalidate();
  assert.ok(s.calls[2].signal.aborted);
  pending[2]({items:['старые']});await flush();
  assert.deepEqual(s.show(),['новые']);
  await s.advance(1000);
  pending[3]({items:[]});await flush();
  assert.deepEqual(s.show(),[]);
});

test('При ошибках чтения удаляем данные, увеличиваем паузу, после успеха восстанавливаем частоту',async t=>{
  const s=scenario(t,{read:n=>{
    if(n>1&&n<=5)throw Object.assign(Error('Сбой'),{status:n===2?503:undefined});
    return {items:[n],stamp:'visible'};
  }});
  await flush();
  await s.advance(60000);
  assert.equal(s.show(),undefined);
  for(const ms of [5000,15000,60000,300000]){
    const old=s.calls.length;
    s.fire('focus');
    await s.advance(ms-1);
    assert.equal(s.calls.length,old);
    await s.advance(1);
    assert.equal(s.calls.at(-1).stamp,undefined);
  }
  assert.deepEqual(s.show(),[6]);
  await s.advance(60000);
  assert.deepEqual(s.show(),[7]);
});

test('429 и Retry-After нельзя обойти возвратом, переподключением или кнопкой',async t=>{
  const s=scenario(t,{read:n=>{
    if(n===1)throw Object.assign(Error('Лимит'),{status:429,retryAfter:'86340'});
    return {items:[]};
  }});
  await flush();
  s.hide(true);s.hide(false);s.fire('offline');s.fire('online');s.watcher.refresh();
  await s.advance(86339999);
  assert.equal(s.calls.length,1);
  await s.advance(1);
  assert.deepEqual(s.show(),[]);
});

for(const status of [401,403])test(status+' завершает чтение и очищает экран',async t=>{
  const s=scenario(t,{read:n=>{
    if(n>1)throw Object.assign(Error('Доступ закрыт'),{status});
    return {items:['только мне']};
  }});
  await flush();await s.advance(60000);
  assert.equal(s.show(),undefined);
  s.fire('focus');s.hide(true);s.hide(false);s.watcher.refresh();
  await s.advance(86400000);
  assert.equal(s.calls.length,2);
  assert.equal(s.errors[0].status,status);
});

test('После обрыва сети событие подключения ускоряет повтор при сетевом сбое',async t=>{
  const s=scenario(t,{online:false,read:n=>{
    if(n===1)throw TypeError('Нет ответа');
    return {items:['актуально']};
  }});
  assert.equal(s.calls.length,0);
  s.fire('online');await flush();
  s.fire('offline');await s.advance(1500);
  s.fire('online');s.fire('focus');await flush();
  assert.deepEqual(s.show(),['актуально']);
  await s.advance(10000);
  assert.equal(s.calls.length,2);
});

test('Карточка · три чтения за время простоя, очистка, только ручной возврат и запрет после 404',async t=>{
  let pauses=0;
  const s=scenario(t,{detail:true,onIdle:()=>pauses++,read:n=>{
    if(n===5)throw Object.assign(Error('Закрыто'),{status:404});
    return {items:{version:n}};
  }});
  await flush();
  await s.advance(60000);
  await s.advance(60000);
  assert.equal(s.show().version,3);
  await s.advance(60000);
  assert.equal(s.show(),undefined);
  assert.equal(pauses,1);
  s.fire('focus');s.fire('keydown');s.fire('wheel');
  await s.advance(86400000);
  assert.equal(s.calls.length,3);
  await s.watcher.refresh();
  assert.equal(s.show().version,4);
  await s.advance(60000);
  assert.equal(s.show(),undefined);
  assert.equal(s.errors[0].status,404);
  await s.watcher.refresh();s.fire('focus');s.hide(true);s.hide(false);
  await s.advance(600000);
  assert.equal(s.calls.length,5);
});

test('Карточка · при взаимодействии за 15 минут 15 GET, при скрытии ни одного',async t=>{
  const s=scenario(t,{detail:true});
  await flush();
  for(let i=1;i<15;i++){
    for(let k=0;k<6;k++)s.fire('pointerdown');
    await s.advance(60000);
  }
  assert.equal(s.calls.length,15);
  assert.deepEqual(s.show(),[15]);
  s.hide(true);
  await s.advance(600000);
  assert.equal(s.show(),undefined);
  assert.equal(s.calls.length,15);
  s.hide(false);s.fire('focus');
  await flush();
  assert.equal(s.calls.length,16);
});

test('Карточка · скрываем старые данные при 503 и не принимаем ответ после простоя',async t=>{
  const pending=Promise.withResolvers();
  const s=scenario(t,{detail:true,read:n=>{
    if(n===1)return {items:['первая']};
    if(n===2)throw Object.assign(Error('Сбой'),{status:503});
    return pending.promise;
  }});
  await flush();await s.advance(60000);
  assert.equal(s.show(),undefined);
  await s.advance(5000);await s.advance(115000);
  assert.ok(s.calls[2].signal.aborted);
  pending.resolve({items:['лишняя']});await flush();
  assert.equal(s.show(),undefined);
  assert.equal(s.calls.length,3);
});
