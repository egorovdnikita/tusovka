import test from 'node:test';
import {buildSync} from 'esbuild';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {freeRelease} from '../deploy/free-release.mjs';

test('В бесплатный выпуск попадает только готовая страница с текущими стилями',async t=>{
  const root=mkdtempSync(join(tmpdir(),'release-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const out=join(root,'release'),origin='https://preview.example.workers.dev';
  const put=(file,text)=>writeFileSync(join(root,file),text);
  put('footer.css','<style>\n.person-avatar[data-scene="stories"]{background:red}\n.place-mark[data-school="college"]{background-image:url(data:image/png;base64,AA==)}.place-mark[data-school="college"] svg{visibility:hidden}\n</style>');
  put('private.txt','Не переносить');
  const template='<link href="v/'+'a'.repeat(20)+'/style.css">';
  put('requisites.html',template+'__NAME__');
  await assert.rejects(freeRelease(origin,out,root),/реквизитов/);
  put('requisites.html',template+'Пример');
  await assert.rejects(freeRelease(origin,out,root),/реквизитов/);
  put('requisites.html',template+'<main><header></header><h2 id="seller">Пример</h2><section id="tariffs"></section><section id="agreement"></section></main>');
  assert.equal(await freeRelease(origin,out,root),29);
  const site=join(out,'site/public');
  assert.deepEqual(readdirSync(site).sort(),['index.html','requisites.html','v']);
  const read=file=>readFileSync(join(site,file),'utf8');
  const version=read('index.html').match(/v\/[a-f0-9]{20}\//)[0];
  // Проверяем импорты уже после замены API на транспорт реального сайта.
  const entry=join(site,version,'assets/app.js');
  const linked=buildSync({entryPoints:[entry],platform:'browser',bundle:true,write:false,
    format:'esm',metafile:true,absWorkingDir:site});
  assert.ok(Object.hasOwn(linked.metafile.inputs,version+'src/client.mjs'));
  assert.ok(Object.keys(linked.metafile.inputs).every(name=>name.startsWith(version)));
  assert.doesNotMatch(linked.outputFiles[0].text,/localhost:|api\.example\.com|data-test-payments/);
  const app=read(version+'assets/app.js');
  assert.match(app,/Сохранить черновик/);
  assert.doesNotMatch(read('index.html'),/data-phone=|data-fixture=|data-deployment="review"/);
  assert.doesNotMatch(app,/Демо-номер|Тестовый участник|СМС не отправляются/);
  assert.match(read(version+'src/api.mjs'),/if\(!ticket\)throw Error/);
  assert.doesNotMatch(app,/Подробности и оформление|Оформить встречу|Ссылка на группу · необязательно|Заполнить из Telegram|event-extra|highlight-action/);
  assert.ok(read('requisites.html').includes(version+'style.css'));
  assert.match(read('index.html'),/<link rel="help" href="\/requisites.html">/);
  assert.doesNotMatch(read('index.html'),/<footer|data-scene|mock-cover/);
  assert.match(read('index.html'),/data-school="college"\] svg\{visibility:hidden\}/);
  const documents=read('requisites.html');
  for(const id of ['licenses','seller','tariffs','agreement']){
    assert.ok(documents.includes('href="#'+id+'"'));
    assert.ok(documents.includes('id="'+id+'"'));
  }
  assert.ok(documents.includes(version+'assets/Box-UI-LICENSE.txt'));
  assert.doesNotMatch(linked.outputFiles[0].text,/Страшилки в 502|Леха Терминатор|Уно на кухне|целый пакет карасей/);
  const plain=join(root,'plain');
  await freeRelease(origin,plain);
  assert.doesNotMatch(readFileSync(join(plain,'site/public/index.html'),'utf8'),/requisites\.html/);
  assert.doesNotMatch(readFileSync(join(out,'worker.js'),'utf8'),/promotion_orders|yookassa/i);
  await assert.rejects(freeRelease(origin,out,root),{code:'EEXIST'});
});
