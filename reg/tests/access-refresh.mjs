import {test} from 'node:test';
import assert from 'node:assert/strict';
import {watchRefresh} from '../src/refresh.mjs';

test('Проверка открытой встречи после записи, выхода, блокировки и возврата из фона',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:100000});
  const doc=Object.assign(new EventTarget(),{hidden:false});
  const win=Object.assign(new EventTarget(),{navigator:{onLine:true}});
  const tick=async ms=>{t.mock.timers.tick(ms);await new Promise(resolve=>setImmediate(resolve));};
  let calls=0,joined=false,allowed=false,visible;
  const watcher=watchRefresh({detail:true,doc,win,
    read:async()=>{calls++;return {items:{participating:joined,hasDirections:allowed}};},
    onData:item=>visible=item.hasDirections,onClear:()=>visible=false,onError:e=>{throw e;}});
  t.after(()=>watcher.stop());
  await tick(5000);
  assert.equal(calls,1);
  joined=allowed=true;
  watcher.invalidate();
  await tick(1000);
  assert.equal(visible,true);
  allowed=false;
  await tick(4999);
  assert.equal(calls,2);
  await tick(1);
  assert.equal(visible,false);
  allowed=true;
  await tick(5000);
  assert.equal(visible,true);
  joined=allowed=false;
  await tick(5000);
  assert.equal(visible,false);
  await tick(5000);
  assert.equal(calls,5);
  joined=allowed=true;
  doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));
  await tick(30000);
  assert.equal(calls,5);
  doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'));
  await tick(0);
  assert.equal(visible,true);
  win.dispatchEvent(new Event('offline'));
  assert.equal(visible,false);
});
