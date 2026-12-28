import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {regRelease} from '../deploy/reg-release.mjs';

test('REG.RU · в www только обработчик и интерфейс, отправка выключена, доступы за пределами сайта',async t=>{
  const tmp=mkdtempSync(join(tmpdir(),'reg-release-')),out=join(tmp,'release');
  t.after(()=>rmSync(tmp,{recursive:true,force:true}));
  writeFileSync(join(tmp,'footer.css'),'<style></style>');
  writeFileSync(join(tmp,'requisites.html'),'<link href="v/'+'a'.repeat(20)+'/style.css"><main><header></header><section id="seller"><a href="mailto:owner@example.com">Почта</a></section><section id="tariffs"></section><section id="agreement"></section></main>');
  const site='https://meet.example.com',api='https://events.example.workers.dev';
  await assert.rejects(regRelease('http://meet.example.com',api,out,tmp));
  await regRelease(site,api,out,tmp);
  const root=join(out,'www','meet.example.com');
  const contents=path=>readFileSync(join(root,path),'utf8');
  assert.match(contents('index.html'),/data-phone="enabled"/);
  assert.match(contents('sms.html'),/Условия получения/);
  assert.match(contents('.htaccess'),/internal\/redeem/);
  assert.match(contents('entry.php'),/dirname\(__DIR__,2\)/);
  assert.deepEqual(readdirSync(root,{recursive:true}).filter(name=>/\.php$|\.sql$|worker\.js|\.env/.test(name)),['entry.php']);
  assert.match(readFileSync(join(out,'tusovka-private','config.example.php'),'utf8'),/'enable'=>false/);
  assert.match(readFileSync(join(out,'worker.js'),'utf8'),/internal\/redeem/);
  await assert.rejects(regRelease(site,api,out,tmp),{code:'EEXIST'});
});
