import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const read=file=>readFileSync(file,'utf8');
const web='.data/reg/web/';
const template=read('reg/documents.html');
const html=read(web+'index.html');
const assets=[...html.matchAll(/(?:href|src)="(tusovka-[a-f0-9]{12}\.(?:js|css))" integrity="([^"]+)"/g)];
assert.equal(assets.length,2);
for(const [,file,integrity] of assets){
  assert.equal(integrity,'sha384-'+createHash('sha384').update(readFileSync(web+file)).digest('base64'));
}
assert.ok(html.includes("default-src 'none'; script-src 'self';"));
const licenses=read(web+'credits.html');
assert.match(read(web+'index.html'),/<link rel="help" href="\/requisites\.html">/);
assert.doesNotMatch(template,/\d{12}|[\w.-]+@[\w.-]+\.[a-z]+|v\/[a-f0-9]{20}\//i);
for(const field of ['__NAME__','__INN__','__EMAIL__'])assert.ok(template.includes(field));
for(const id of ['seller','tariffs','agreement','privacy','rules','processing','removal','complaints','recommendations']){
  assert.ok(licenses.includes('href="/requisites.html#'+id+'"'));
  assert.ok(template.includes('href="#'+id+'"'));
}
for(const page of [template,licenses]){
  for(const [,path,id] of page.matchAll(/href="([^"#]*)#([^"]+)"/g)){
    const target=path==='/credits.html'?licenses:path==='/requisites.html'?template:page;
    assert.equal(target.split('id="'+id+'"').length,2,'Проверить ссылку '+path+'#'+id);
  }
}
assert.equal(JSON.parse(read('deploy/firebase-redirect.example.json')).hosting.redirects
  .find(rule=>rule.source==='/requisites.html').destination,'https://example.com/requisites.html');
for(const id of ['processing','distribution','image']){
  assert.ok(template.includes('<section id="'+id+'" class="blank">'));
}
assert.doesNotMatch(template,/<(?:form|input|textarea|script)\b/i);
assert.match(template,/https:\/\/__REG_HOST__\/#meeting-/);
for(const file of ['editor','profile','feed']){
  const source=read('reg/src/'+file+'.jsx');
  for(const [,id] of source.matchAll(/(?:requisites\.html#|<DocumentLink id=")([a-z]+)/g)){
    assert.equal(template.split('id="'+id+'"').length,2,file+': '+id);
  }
}
const publish=read('reg/publish.mjs');
assert.doesNotMatch(publish,/post\(['"]\/board\.php/);
assert.match(publish,/session\.boardReady/);
assert.ok(template.includes('«Мои данные»')&&template.includes('«Прекратить показ»'));
assert.match(read('reg/src/profile.jsx'),/setPhoto\(await avatarPhoto\(file\)\);setPublicPhoto\(false\)/);
assert.match(read('reg/src/profile.jsx'),/name="publicPhoto" checked=\{publicPhoto\}/);
console.log('Проверены документы, бланки, ссылки и проверка выпуска без выгрузки встреч');

// Панель модератора не должна возвращаться в профиль или открываться из старых ссылок.
const client=read(web+assets.find(([,file])=>file.endsWith('.js'))[1]);
assert.doesNotMatch(client+template,/Мои жалобы|myReports|#reports|#moderation/);
assert.doesNotMatch(read('reg/src/profile.jsx'),/onReview|onReports|Модерация|\?admin/);
assert.match(client,/Модерация · Тусовка/);
assert.match(client,/Отправить и скрыть/);
assert.match(template,/Сохраните номер обращения/);

assert.doesNotMatch(client+template,/Сохранить фото в профиле на всех устройствах|Этот домен не поддерживается|Подойдёт почта Mail/);
assert.doesNotMatch(read('reg/src/profile.jsx'),/name="syncPhoto"/);
const {profilePhotoUpdate,publicationAuthor}=await import('../src/identity.js');
const photo='data:image/jpeg;base64,dGVzdA==';
const expected={syncPhoto:true,profilePhoto:photo,photoRevision:0,photoPrivacy:'v4'};
assert.deepEqual(profilePhotoUpdate(null,photo,'v4'),expected);
assert.deepEqual(profilePhotoUpdate({photo},photo,'v4'),expected);
const synced={photo,syncedPhoto:true,photoRevision:2,name:'Тест',emoji:'🍊'};
assert.deepEqual(profilePhotoUpdate(synced,photo,'v4'),{});
assert.deepEqual(profilePhotoUpdate(synced,photo+'x','v4'),{...expected,photoRevision:2,profilePhoto:photo+'x'});
assert.deepEqual(profilePhotoUpdate(synced,'','v4'),{syncPhoto:false,photoRevision:2});
assert.deepEqual(profilePhotoUpdate(null,'','v4'),{});
assert.equal(publicationAuthor(synced).photo,undefined);
assert.equal(publicationAuthor({...synced,publicPhoto:true}).photo,photo);
console.log('Проверены перенос, замена и удаление фото, отдельный выбор для публичных встреч');
