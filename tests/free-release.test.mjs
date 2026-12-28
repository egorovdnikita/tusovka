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
  put('footer.html','<footer><a href="/requisites.html">Услуги</a></footer>');
  put('footer.css','<style>#site-info{display:flex}</style>');
  put('private.txt','Не переносить');
  const template='<link href="v/'+'a'.repeat(20)+'/style.css">';
  put('requisites.html',template+'__NAME__');
  await assert.rejects(freeRelease(origin,out,root),/реквизитов/);
  put('requisites.html',template+'Пример');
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
  assert.ok(read('requisites.html').includes(version+'style.css'));
  // Подвал должен прокручиваться с лентой, иначе он останется за границей мобильного окна.
  assert.match(read('index.html'),/<div id="page-scroll">\s*<div id="root">[^<]*<\/div>\s*<footer>.*href="\/requisites.html".*<\/footer>\s*<\/div>/);
  assert.doesNotMatch(readFileSync(join(out,'worker.js'),'utf8'),/promotion_orders|yookassa/i);
  await assert.rejects(freeRelease(origin,out,root),{code:'EEXIST'});
});
