import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync,existsSync,readFileSync,appendFileSync,writeFileSync} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {pack} from '../deploy/cloud-shell.mjs';
import {boardBundle,buildBoard} from '../deploy/board.mjs';

const archive=join(mkdtempSync(join(tmpdir(),'hosting-test-')),'site.zip');
const result=pack(archive);
assert.equal(result.entries,30);
assert.equal(result.publicFiles,28);
const origin='https://events.example.workers.dev';
function extracted(){
  const cwd=mkdtempSync(join(tmpdir(),'hosting-check-'));
  execFileSync('unzip',['-q',archive],{cwd});
  const setup=value=>spawnSync(process.execPath,['configure.mjs',value],{cwd,encoding:'utf8'});
  return {cwd,setup,site:join(cwd,'site')};
}
test('Cloud Shell · полный состав ZIP, проверка всех байтов, другой адрес меняет версию и CSP',()=>{
  const result=pack(archive,true);
  assert.equal(result.publicFiles,28);
  const {cwd,setup,site}=extracted();
  assert.ok(!existsSync(join(cwd,'firebase.json'))&&!existsSync(site));
  writeFileSync(join(cwd,'template','extra.txt'),'Посторонний материал');
  assert.equal(setup(origin+'/').status,0);
  assert.equal(buildBoard(origin,site,true),28);
  const {hosting}=JSON.parse(readFileSync(join(site,'firebase.json'),'utf8'));
  assert.equal(hosting.public,'public');
  for(const key of ['target','site','rewrites','redirects','predeploy','postdeploy'])assert.equal(hosting[key],undefined);
  assert.equal(setup(origin).status,1);
});
test('Cloud Shell · отказ до создания каталога при ошибке адреса или повреждении архива',()=>{
  const {cwd,setup,site}=extracted();
  for(const value of ['','http://example.com',origin+'?token=wrong',origin+'#bad',origin+'/api',
    origin+'@example.com',origin+':1234','https://-bad.example.workers.dev',origin+'.example.com']){
    assert.notEqual(setup(value).status,0);
    assert.equal(existsSync(site),false);
  }
  appendFileSync(join(cwd,'template','index.html'),' ');
  assert.notEqual(setup(origin).status,0);
  assert.equal(existsSync(site),false);
});


test('Упаковка · архив не содержит историю, операторские файлы, фото и привязку к проекту',()=>{
  const names=execFileSync('unzip',['-Z1',archive],{encoding:'utf8'}).trim().split('\n');
  assert.equal(names.length,result.entries);
  for(const path of names){
    assert.match(path,/^(?:configure\.mjs|template\/[-A-Za-z0-9_./]+)$/);
    assert.doesNotMatch(path,/\.git|node_modules|\.sql|\.zip|\.jpg|\.png|\.svg|\.env|\.pem|\.firebaserc|worker\.js/);
  }
  const {cwd}=extracted();
  const client=readFileSync(join(cwd,'template/src/connection.mjs'),'utf8');
  assert.match(client,/__WORKER_ORIGIN__/);
  assert.doesNotMatch(client,/workers\.dev|localhost|fixture-only/);
  assert.throws(()=>pack(archive),/другим именем/);
});
