import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {monitor} from '../monitor.mjs';

const origin='https://example.com',revision='1'.repeat(40);
const sri=createHash('sha384').update('content').digest('base64');
const html='<meta name="build-revision" content="'+revision+'">'+['css','js'].map(ext=>
  '<link href="tusovka-123456789012.'+ext+'" integrity="sha384-'+sri+'">').join('');
const session={revision,user:null,active:true,boardReady:true,mailReady:true,documentsReady:true,moderationReady:true,backupReady:true,retentionReady:true,deletionLogReady:true};
const headers={'Cache-Control':'no-store','Strict-Transport-Security':'max-age=86400','Cross-Origin-Resource-Policy':'same-origin'};
const probe=(update={},asset='content',security=headers)=>monitor(origin,async(url,opt)=>{
  assert.equal(new URL(url).origin,origin);
  assert.equal(opt.redirect,'error');
  if(url.startsWith(origin+'/?check='))return new Response(html);
  if(url.startsWith(origin+'/tusovka-'))return new Response(asset);
  assert.equal(url,origin+'/auth-api/session');
  assert.equal(opt.body,'{"checkBoard":true}');
  return new Response(JSON.stringify({...session,...update}),{headers:security});
});
await probe();
for(const flag of Object.keys(session))await assert.rejects(probe({[flag]:false}));
await assert.rejects(probe({},'wrong'),/целостность/);
await assert.rejects(probe({},'content',{}),/заголовки/);
await assert.rejects(monitor(origin,async()=>new Response('',{status:503})),/HTTP/);
console.log('Проверены мониторинг, 503, повреждение файла, заголовки и отказы компонентов');
