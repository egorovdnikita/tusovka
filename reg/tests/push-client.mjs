import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readdirSync,readFileSync} from 'node:fs';
import {activate,allowed,browserChannel,revoked} from '../src/web-push.mjs';
import {pushConsent,pushText} from '../src/push-consent.mjs';

const version=createHash('sha256').update(JSON.stringify(pushConsent)).digest('hex');
const web='.data/reg/web/';
const js=readFileSync(web+readdirSync(web).find(n=>n.endsWith('.js')),'utf8');
const php=readFileSync(web+'live.php','utf8');
// Центр уведомлений и запросы прочтения исключены даже для вошедших пользователей.
assert.doesNotMatch(js,/notices-button|readNotices|["']notices["']/);
assert.ok(js.includes('pendingFeedback')&&js.includes('Как прошла встреча?'));
assert.ok(!js.includes('Notification.requestPermission')&&!js.includes(version));
assert.ok(php.includes(version));
assert.ok(php.includes("const MEETING_NOTIFICATIONS='off'==='on'"));
assert.ok(php.includes('const EXTERNAL_PUSH=false;'));
assert.ok(php.includes('$deliveryAllowed=EXTERNAL_PUSH&&MEETING_NOTIFICATIONS&&'));
assert.ok(php.includes('$contacts&&EXTERNAL_PUSH&&MEETING_NOTIFICATIONS),MEETING_NOTIFICATIONS)'));
assert.ok(!js.includes('__PUSH_CONSENT__')&&!php.includes('__PUSH_CONSENT__'));
assert.match(php,/const PUSH_CONSENT = '[a-f0-9]{64}'/);
assert.ok(!php.includes("const CONTACTS='"+version+"'"));
const chrome=[{brand:'Google Chrome'}];
assert.equal(browserChannel('iPhone AppleWebKit',[],false),'');
assert.equal(browserChannel('iPhone AppleWebKit',[],true),'apple');
assert.equal(browserChannel('Macintosh AppleWebKit Version/18.0 Safari/605.1',[],false,5),'');
assert.equal(browserChannel('Macintosh Version/18 Safari/605',[]),'apple');
assert.equal(browserChannel('Chrome/132',chrome),'google');
assert.equal(browserChannel('Firefox/131',[]),'mozilla');
for(const name of ['Android Firefox/135','Edg/133 Chrome/132','Telegram Chrome/136','YaBrowser Chrome/133','Unknown'])
  assert.equal(browserChannel(name,chrome),'');
assert.equal(browserChannel('Chrome/132',[]),'');
const push={key:'B'+'A'.repeat(86),providers:['apple'],consent:version};
const channel='apple';
assert.ok(!allowed(push,'google',version)&&!allowed(null,'apple',version));
assert.ok(!allowed({...push,providers:[]},channel,version));
assert.ok(!allowed({...push,key:null},channel,version));
assert.ok(!allowed(push,channel,'old'));
const endpoints={apple:'https://web.push.apple.com/fixture-subscription',
  google:'https://fcm.googleapis.com/fcm/send/fixture-subscription',
  mozilla:'https://updates.push.services.mozilla.com/wpush/v2/fixture-subscription'};
const log=[];
let endpoint=endpoints.apple;
const sub={get endpoint(){return endpoint;},unsubscribe:async()=>log.push('remove')};
const options={push,channel,confirmed:true,version,permission:async()=>{log.push('ask');return 'granted';},
  recheck:async()=>{log.push('check');return push;},
  register:async()=>({active:true,pushManager:{
    getSubscription:async()=>null,
    subscribe:async settings=>{
      assert.ok(settings.userVisibleOnly&&settings.applicationServerKey.length===65);
      log.push('subscribe');return sub;
    }
  }}),
  save:async url=>{assert.equal(url,endpoint);log.push('save');}
};
for(const patch of [{confirmed:false},{channel:'google'},{version:'other'},{push:null}]){
  await assert.rejects(activate({...options,...patch}),{code:'pushPaused'});
  assert.deepEqual(log,[]);
}
assert.equal(await activate({...options,permission:async()=>'denied'}),false);
assert.deepEqual(log,[]);
await assert.rejects(activate({...options,recheck:async()=>null}),{code:'pushPaused'});
assert.deepEqual(log.splice(0),['ask']);
for(const route of Object.keys(endpoints)){
  endpoint=endpoints[route];
  const enabled={...push,providers:[route]};
  assert.ok(pushText(pushConsent.label,route).includes(pushConsent.providers[route]));
  assert.ok(await activate({...options,push:enabled,channel:route,recheck:async()=>{log.push('check');return enabled;}}));
  assert.deepEqual(log.splice(0),['ask','check','subscribe','save']);
}
for(endpoint of [endpoints.google,'https://example.com/not-a-provider']){
  await assert.rejects(activate(options),{code:'pushPaused'});
  assert.deepEqual(log.splice(0),['ask','check','subscribe','remove']);
}
endpoint=endpoints.apple;
await assert.rejects(activate({...options,save:async()=>{throw Error('offline');}}),/offline/);
assert.deepEqual(log.splice(0),['ask','check','subscribe','remove']);
assert.equal(await revoked('denied',()=>assert.fail()),true);
assert.equal(await revoked('default',()=>assert.fail()),true);
assert.equal(await revoked('granted',options.register),true);
assert.equal(await revoked('granted',async()=>({pushManager:{getSubscription:async()=>sub}})),false);
assert.equal(await revoked('granted',async()=>{throw Error('temporary');}),false);
console.log('Web Push в браузере — предварительный допуск, отдельное согласие, три маршрута и отзыв проверены без сети.');
