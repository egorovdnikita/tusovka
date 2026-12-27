import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,readdirSync,rmSync,existsSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {prepare,verify,hosting} from '../deploy/prepare.mjs';
import {api,staticDemo} from '../src/api.mjs';

function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'tusovka-static-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return join(dir,'dist');
}

test('Spark · повторяемая сборка, модули и файлы шрифтов не выходят за пределы версии',t=>{
  const out=fixture(t);
  const files=prepare(out);
  assert.deepEqual(prepare(out),files);
  const names=readdirSync(out,{recursive:true,withFileTypes:true}).filter(d=>d.isFile());
  assert.equal(names.length,files.size);
  const html=readFileSync(join(out,'index.html'),'utf8');
  assert.match(html,/data-deployment="static"/);
  const version=html.match(/v\/[0-9a-f]{20}\//)[0];
  for(const [,path] of html.matchAll(/(?:href|src)="(v\/[^"]+)"/g))assert.ok(files.has(path));
  for(const [path,bytes] of files){
    assert.ok(path==='index.html'||path.startsWith(version));
    assert.doesNotMatch(path,/\.(?:jpg|png|svg|sql|sqlite|jsx|toml|json|md)$|server|deploy|checks|tests|\.env/i);
    if(!/\.(?:js|mjs|html|css)$/.test(path))continue;
    const text=bytes.toString();
    assert.doesNotMatch(text,/chatgpt\.site|workers\.dev|netlify\.app|PROXY_SECRET|\/Users\/|TELEGRAM_BOT_TOKEN|\/api\/meetings/);
    for(const [,target] of text.matchAll(/(?:from ['"]|url\()([.\w/-]+)(?:['"]|\))/g)){
      const file=resolve(out,dirname(path),target);
      assert.ok(file.startsWith(join(out,version))&&existsSync(file),path+' → '+target);
    }
  }
  assert.deepEqual(files.get(version+'src/api.mjs'),readFileSync(new URL('../src/api.mjs',import.meta.url)));
});

test('Spark · посторонние файлы не попадают в папку публикации при повторной сборке',t=>{
  const out=fixture(t);
  prepare(out);
  writeFileSync(join(out,'unexpected.txt'),'test');
  assert.throws(()=>verify(out),/посторонний файл/);
  assert.throws(()=>prepare(out),/посторонний файл/);
  assert.equal(readFileSync(join(out,'unexpected.txt'),'utf8'),'test');
});

test('Spark · проверка каталога замечает изменения HTML и сохраняет файл',t=>{
  const out=fixture(t);
  assert.deepEqual(prepare(out),verify(out));
  const index=join(out,'index.html');
  const edited=readFileSync(index,'utf8')+'<!-- test -->';
  writeFileSync(index,edited);
  assert.throws(()=>verify(out),/не совпадает/);
  assert.equal(readFileSync(index,'utf8'),edited);
});

test('Spark · нет цели публикации, прокси, API, функций и прямой записи',async()=>{
  assert.deepEqual(Object.keys(hosting).sort(),['headers','ignore','public']);
  assert.equal(hosting.public,'dist');
  const get=(source,key)=>hosting.headers.find(rule=>rule.source===source)?.headers.find(h=>h.key===key)?.value;
  assert.match(get('**','Content-Security-Policy'),/connect-src 'none'/);
  assert.match(get('**','Content-Security-Policy'),/form-action 'none'/);
  assert.match(get('**','X-Robots-Tag'),/noindex/);
  assert.match(get('/v/**','Cache-Control'),/immutable/);
  assert.equal(get('/','Cache-Control'),'no-cache');
  assert.equal(get('**/*.html','Cache-Control'),'no-cache');
  assert.match(get('**/*.mjs','Content-Type'),/javascript/);
  assert.equal(staticDemo,true);
  for(const action of Object.values(api))await assert.rejects(action(),/нет серверного хранения/);
});
