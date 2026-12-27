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

test('Локальная афиша · пустой список без сессии',async()=>{
  const preview=await boardPreview();
  try{
    const index=await fetch(preview.page);
    assert.match(await index.text(),/data-deployment="review"/);
    const list=await fetch(preview.origin+'/api/board',{headers:{Origin:preview.page}});
    assert.deepEqual(await list.json(),[]);
    assert.equal(preview.sql.prepare('SELECT count(*) n FROM access_grants').get().n,0);
  }finally{preview.close();}
});
