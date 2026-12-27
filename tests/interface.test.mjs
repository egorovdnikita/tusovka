import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {boardBundle,buildBoard} from '../deploy/board.mjs';
import {boardPreview} from '../checks/board-preview.mjs';
const origin='https://preview.example.workers.dev';

test('Афиша · сборка отделена от демо, тестовых ролей, базы и локальных материалов',()=>{
  const {files,hosting}=boardBundle(origin);
  assert.equal(hosting.public,'public');
  assert.match(files.get('index.html').toString(),/data-deployment="board"/);
  assert.ok(hosting.headers[0].headers[0].value.includes('connect-src '+origin+';'));
  for(const name of files.keys())assert.doesNotMatch(name,/sqlite|server|worker\.mjs|\.jpg$|\.sql$|\.png$|\.env/);
  const all=Buffer.concat([...files.values()]).toString();
  assert.ok(all.includes(origin));
  assert.doesNotMatch(all,/localhost:|api\.example\.com|'автор':'a'|access_grants|\.workers\.dev\//);
  for(const bad of ['http://localhost:5000',origin+'@example.com',origin+'/secret','https://example.com'])
    assert.throws(()=>boardBundle(bad));
  const out=join(mkdtempSync(join(tmpdir(),'board-output-')),'release');
  assert.equal(buildBoard(origin,out),files.size);
  assert.equal(buildBoard(origin,out,true),files.size);
  assert.throws(()=>buildBoard(origin,out));
  assert.ok(readFileSync(join(out,'firebase.json'),'utf8').includes(origin));
});


test('Интерфейс · тайлы используют только Worker, тестовая подложка не попадает на сайт',()=>{
  const {files,hosting}=boardBundle(origin);
  const client=[...files].find(([p])=>p.endsWith('/src/api.mjs'))[1].toString();
  assert.ok(client.includes("origin+'/api/tiles/'"));
  assert.doesNotMatch(client,/YANDEX_TILES_KEY|fixture-only|__YANDEX_LOGO__|data:image\/svg/);
  const csp=hosting.headers[0].headers.find(h=>h.key==='Content-Security-Policy').value;
  assert.ok(csp.includes('connect-src '+origin+';'));
  assert.doesNotMatch(csp,/yandex|2gis/i);
});

test('Локальная афиша · схемы, тестовый PNG и пустой список без сессии',async()=>{
  for(const tiles of [false,true]){
    const preview=await boardPreview({tiles});
    try{
      const options={headers:{Origin:preview.page}};
      const index=await fetch(preview.page);
      assert.match(await index.text(),/data-deployment="review"/);
      const list=await fetch(preview.origin+'/api/board',options);
      assert.equal(list.headers.get('X-Tusovka-Map'),tiles?'pick':null);
      assert.deepEqual(await list.json(),[]);
      const png=await fetch(preview.origin+'/api/tiles/14/14096/4567',options);
      assert.equal(png.status,tiles?200:404);
      if(tiles)assert.equal(png.headers.get('content-type'),'image/png');
      assert.equal(preview.sql.prepare('SELECT count(*) n FROM access_grants').get().n,0);
    }finally{preview.close();}
  }
});
