import {publicAvatarDocuments} from '../public-avatar-documents.mjs';
import {signatureDocuments} from '../signature-documents.mjs';
import {linkDocuments} from '../link-documents.mjs';
import {emojiDocuments} from '../emoji-documents.mjs';
import {publicationDocuments} from '../publication-documents.mjs';
import {incidentDocuments} from '../incident-documents.mjs';
import {caseDocuments} from '../case-documents.mjs';
import {deletionDocuments} from '../deletion-documents.mjs';
import {photoDocuments} from '../photo-documents.mjs';
import {visibilityDocuments} from '../visibility-documents.mjs';
import {accessDocuments} from '../access-documents.mjs';
import {retentionDocuments} from '../retention-documents.mjs';
import {profileAvatarDocuments} from '../profile-avatar-documents.mjs';
import {participantPhotoDocuments} from '../participant-photo-documents.mjs';
import {readFileSync,readdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mailDomains} from '../src/email-address.js';
import {adultDocuments} from '../adult-documents.mjs';
import {participationDocuments} from '../participation-documents.mjs';
import {telegramDocuments} from '../telegram-documents.mjs';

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
const page=read('.data/reg/requisites.html');
const launch=read('.data/reg/requisites-v24.html');
const current=read('.data/reg/requisites-contacts.html');
const edition26=read('.data/reg/requisites-v26.html');
assert.match(edition26,/№ 26/);
const edition27=read('.data/reg/requisites-v27.html');
assert.match(edition27,/№ 27/);
const edition28=read('.data/reg/requisites-v28.html');
assert.equal(signatureDocuments(edition27),edition28);
assert.match(current,/Фото профиля необязательно/);
const edition29=read('.data/reg/requisites-v29.html');
assert.match(edition29,/Гости фото не видят/);
assert.match(current,/Личные фото не предназначены для открытого показа/);
assert.doesNotMatch(current,/Загрузка и показ фото пользователей и обложек отключены/);
assert.throws(()=>signatureDocuments(current),/исходную редакцию 27/);
const edition30=read('.data/reg/requisites-v30.html');
assert.match(edition30,/№ 30/);
const edition31=read('.data/reg/requisites-v31.html');
assert.match(edition31,/№ 31/);
const edition32=read('.data/reg/requisites-v32.html');
assert.match(edition32,/№ 32/);
const edition33=read('.data/reg/requisites-v33.html');
assert.match(edition33,/№ 33/);
const edition34=read('.data/reg/requisites-v34.html');
assert.match(edition34,/№ 34/);
const edition35=read('.data/reg/requisites-v35.html');
assert.match(edition35,/№ 35/);
assert.match(edition35,/Гости фото не видят/);
assert.match(current,/№ 36/);
assert.equal(publicAvatarDocuments(edition35),current);
assert.throws(()=>publicAvatarDocuments(current),/Нужна редакция 35/);
assert.doesNotMatch(current,/Yandex Object Storage|В облаке/);
assert.doesNotMatch(read(web+'live.php'),/storage[.]yandexcloud[.]net|RemoteBackup|object-storage[.]json/);
assert.match(current,/личный опрос в профиле/);
assert.doesNotMatch(current,/в разделе «Уведомления»/);
assert.doesNotMatch(current,/Разрешаю показ профиля в ленте|Гости видят только фото|Новые ответы не собираем|Уведомления о встречах отключены/);
assert.match(current,/ответы на опрос/);
assert.match(current,/Открытый показ снимков реальных людей запрещён/);
assert.doesNotMatch(current,/Открытый показ фото на сайте отключён|Фото останется внутри встречи|Фото в открытую подпись не входит/);
assert.doesNotMatch(current,/Разрешить показ и опубликовать|в окне «Организатор»/);
for(const id of ['agreement','privacy','avatar']){
  const section=current.split('<section id="'+id+'"')[1].split('</section>')[0];
  assert.match(section,/«Показать ник и эмодзи в ленте»/);
  assert.match(section,/«Показать ник и аватарку всем»/);
  assert.match(section,/без изображений реальных людей и личных данных/);
  assert.match(section,/«Организатор» и (?:нейтральный значок )?👤/);
}
assert.doesNotMatch(current,/Показать подпись всем|второй эмодзи служит статусом/);
assert.match(current,/Прежние разрешения на показ ника и эмодзи не открывают картинку/);
assert.match(current,/«Показать аватарку всем» и подтвердить показ текущей картинки/);
assert.match(current,/Новую аватарку нужно разрешить отдельно/);
assert.match(current,/метку конкретного изображения с идентификатором встречи/);
assert.match(current,/при ближайшей автоматической очистке после окончания показа/);
assert.match(current,/«Скрыть подпись» и оставить встречу в ленте/);
assert.match(current,/до скрытия подписи, изменения псевдонима или оформления либо удаления встречи/);
assert.match(current,/Возврат прежних значений её не восстановит/);
assert.match(current,/Смена только учебного заведения подпись не скрывает/);
assert.match(current,/Настройки профиля и публикация встречи не заменяют/);
assert.match(current,/Открыть подпись заново в опубликованной встрече нельзя/);
assert.doesNotMatch(current,/Чтобы убрать подпись с сайта, прекратите|При полном совпадении с прежней подписью|Публикуя встречу, вы открываете всем|карточка организатора с публичной подписью/);
assert.match(current,/четырёх разных встречах/);
assert.match(current,/каждые пять секунд/);
assert.match(current,/Возврат встречи в ленту после жалобы/);
assert.match(current,/внутренние идентификаторы профиля и встречи и дату учёта/);
assert.match(current,/учебное заведение участника в списке/);
assert.match(current,/Знак встречи доступен сразу/);
assert.doesNotMatch(current,/необязательный статус|убрать его|В шапке можно открыть профиль организатора/);
assert.match(current,/Как меня найти/);
assert.match(current,/id="telegram-check"/);
assert.match(current,/Проверка Telegram приостановлена/);
assert.doesNotMatch(current,/В пилотном режиме при нажатии|При добровольной проверке Telegram/);
assert.match(read(web+'live.php'),/const PAUSED=true;/);
for(const id of ['agreement','privacy','contacts','avatar']){
  const section=current.split('<section id="'+id+'"')[1].split('</section>')[0];
  assert.ok(read(web+'live.php').includes(createHash('sha256').update('<section id="'+id+'"'+section+'</section>').digest('hex')));
}
for(const [,id] of current.matchAll(/href="#([^"]+)"/g))assert.ok(current.includes('id="'+id+'"'),id);
assert.match(read(web+'live.php'),/api\.telegram\.org|TelegramBot|telegram\.token|sendMessage\(/);

const legacy=read(web+'credits.html');
assert.doesNotMatch(page,/id="contacts"/);
for(const id of ['agreement','privacy','contacts']){
  const section=launch.match(new RegExp('<section id="'+id+'"[^]*?</section>'))[0];
  assert.ok(section.includes('Telegram'),id);
  assert.match(section,/галочк[аи]/i);
  assert.doesNotMatch(section,/WhatsApp|не проверяет принадлежность|вход через Telegram/i);
}
for(const id of ['agreement','privacy','contacts','avatar']){
  const prior=edition35.match(new RegExp('<section id="'+id+'"[^]*?</section>'))[0];
  assert.ok(read(web+'live.php').includes(createHash('sha256').update(prior).digest('hex')));
}
assert.ok(!launch.includes('SMS Aero')&&launch.includes('только для связи'));
assert.ok(!launch.includes('начатая публикация может завершиться автоматически'));
assert.equal(launch.split('id="contacts"').length,2);
for(const [,id] of launch.matchAll(/href="#([^"]+)"/g))assert.ok(launch.includes('id="'+id+'"'));
assert.equal(readdirSync(web).length,5);
assert.match(legacy,/http-equiv="refresh" content="0;url=\/requisites\.html#licenses"/);
assert.match(legacy,/href="\/requisites\.html#licenses"/);
assert.match(html,/<link rel="help" href="\/requisites\.html">/);
assert.doesNotMatch(template,/\d{12}|[\w.-]+@[\w.-]+\.[a-z]+|v\/[a-f0-9]{20}\//i);
for(const field of ['__NAME__','__INN__','__EMAIL__'])assert.ok(template.includes(field)&&page.includes(field));
assert.doesNotMatch(page,/LICENSE_TEXTS|BOX_UI|__REG_HOST__|\/credits\.html|<(?:script|form|textarea|input)\b/i);
assert.ok(Buffer.byteLength(page)<100000);
assert.match(page,/--surface-base-fill-page:[^;]+;/);
const themes=Object.fromEntries([...page.matchAll(/name="theme-color" media="\(prefers-color-scheme: (light|dark)\)" content="(#[a-f0-9]+)"/g)]
  .map(([,mode,color])=>[mode,color]));
assert.equal(Object.keys(themes).length,2);
for(const [mode,color] of Object.entries(themes)){
  assert.ok(html.includes('media="(prefers-color-scheme: '+mode+')" content="'+color+'"'));
  const rules=mode==='light'?page.split('@media(prefers-color-scheme:dark)')[0]:page.split('@media(prefers-color-scheme:dark)')[1];
  assert.ok(rules.includes('--surface-base-fill-page:'+color+';'));
}
assert.ok(page.includes(read('reg/scroll-fade.css')));
assert.match(read('reg/src/profile.jsx'),/<DocumentLink id="privacy">Политика конфиденциальности<\/DocumentLink>/);
assert.match(page,/@media\(prefers-color-scheme:dark\)/);
assert.match(page,/\bui-rounded/);
const ids=[...page.matchAll(/\bid="([^"]+)"/g)].map(match=>match[1]);
assert.equal(ids.length,new Set(ids).size,'Повторный идентификатор');
for(const [,id] of (page+legacy).matchAll(/href="(?:\/requisites\.html)?#([^"]+)"/g)){
  assert.ok(ids.includes(id),'Проверить ссылку #'+id);
}
for(const id of ['seller','tariffs','agreement','privacy','rules','processing','distribution','image','avatar','removal','complaints','report','recommendations','licenses']){
  assert.ok(ids.includes(id),'Пропущен раздел '+id);
  if(id!=='tariffs'&&id!=='licenses')assert.ok(page.includes('href="#'+id+'"'),'Нет ссылки на '+id);
}
for(const label of ['О сервисе','Помощь и контакты','Данные и согласия','Лицензии','Интерфейс и шрифты','Приглашения',
  'Пожаловаться на встречу','Написать оператору','Написать на почту','Как отозвать согласие']){
  assert.ok(page.includes('>'+label+'<'),label);
}
for(const file of readdirSync('assets').filter(file=>file.endsWith('-LICENSE.txt'))){
  const notice=read('assets/'+file).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  assert.ok(page.includes(notice)&&ids.includes(file.slice(0,-4)),file);
}
for(const id of ['agreement','privacy','avatar']){
  const section=html=>html.match(new RegExp('<section id="'+id+'"[^]*?</section>'))[0];
  assert.equal(section(page),section(template),'Сборка изменила редакцию '+id);
  assert.ok(read(web+'live.php').includes(createHash('sha256').update(section(page)).digest('hex')));
}
assert.equal(JSON.parse(read('deploy/firebase-redirect.example.json')).hosting.redirects
  .find(rule=>rule.source==='/requisites.html').destination,'https://example.com/requisites.html');
for(const id of ['processing','distribution','image']){
  assert.ok(template.includes('<section id="'+id+'" class="blank">'));
}
assert.doesNotMatch(template,/<(?:form|input|textarea|script)\b/i);
assert.match(template,/https:\/\/__REG_HOST__\/#meeting-/);
for(const file of readdirSync('reg/src').filter(name=>name.endsWith('.jsx'))){
  const source=read('reg/src/'+file);
  for(const [,id] of source.matchAll(/(?:requisites\.html#|<DocumentLink id=")([a-z-]+)/g)){
    assert.equal(launch.split('id="'+id+'"').length,2,file+': '+id);
  }
}
const publish=read('reg/publish.mjs');
// В GitHub можно скачать только два общих справочника. Ни ленту, ни данные встреч туда не запрашиваем.
const calls=publish.match(/post\([^\n]+/g);
assert.deepEqual(calls,[
  "post('/auth-api/session',{checkBoard:true});",
  "post('/board.php',{op:'cityCatalog'});",
  "post('/board.php',{op:'cityMap'});"
]);
assert.equal(publish.match(/\/board\.php/g)?.length,2);
assert.doesNotMatch(publish,/op:\s*['"](?:list|get|directions|participants|export)['"]/);
assert.match(publish,/session\.boardReady/);
assert.match(page,/«Прекратить показ»/);
const previous=read('.data/reg/requisites-v9.html');
assert.match(previous,/№ 9/);
assert.match(previous,/скопировать мой номер WhatsApp/);
const edition10=read('.data/reg/requisites-v10.html');
assert.match(edition10,/№ 10/);
assert.equal(telegramDocuments(previous),edition10);
const edition11=read('.data/reg/requisites-v11.html');
assert.match(edition11,/№ 11/);
const edition12=read('.data/reg/requisites-v12.html');
assert.equal(adultDocuments(edition11),edition12);
const edition13=read('.data/reg/requisites-v13.html');
assert.equal(participantPhotoDocuments(edition12),edition13);
const edition14=read('.data/reg/requisites-v14.html');
assert.equal(profileAvatarDocuments(edition13),edition14);
const edition15=read('.data/reg/requisites-v15.html');
assert.equal(retentionDocuments(edition14),edition15);
const edition16=read('.data/reg/requisites-v16.html');
assert.equal(accessDocuments(edition15),edition16);
const edition17=read('.data/reg/requisites-v17.html');
assert.equal(visibilityDocuments(edition16),edition17);
const edition18=read('.data/reg/requisites-v18.html');
assert.equal(photoDocuments(edition17),edition18);
const edition19=read('.data/reg/requisites-v19.html');
assert.equal(deletionDocuments(edition18),edition19);
const edition20=read('.data/reg/requisites-v20.html');
assert.equal(caseDocuments(edition19),edition20);
const edition21=read('.data/reg/requisites-v21.html');
assert.equal(incidentDocuments(edition20),edition21);
const edition22=read('.data/reg/requisites-v22.html');
assert.equal(publicationDocuments(edition21),edition22);
const edition23=read('.data/reg/requisites-v23.html');
assert.equal(emojiDocuments(edition22),edition23);
assert.equal(linkDocuments(edition23),launch);
assert.throws(()=>linkDocuments(launch),/исходную редакцию/);
assert.match(launch,/Скопировать ссылку/);
assert.match(launch,/идентификатором встречи/);
assert.match(launch,/превью ещё до отправки сообщения/);
assert.doesNotMatch(launch,/картинку приглашения|пересылке приглашения|сторис|сториз|QR-LICENSE|icon-qr-code|QR Code Generator|qrcode-generator/i);
for(const [,id] of launch.matchAll(/href="#([^"]+)"/g))assert.ok(launch.includes('id="'+id+'"'),id);
for(const id of ['contacts','avatar','distribution','processing']){
  const section=html=>html.match(new RegExp('<section id="'+id+'"[^]*?</section>'))?.[0];
  assert.ok(section(edition23),id);
  assert.equal(section(launch),section(edition23),id);
}
assert.throws(()=>emojiDocuments(launch),/исходную редакцию/);
assert.throws(()=>publicationDocuments(launch),/исходную редакцию/);
assert.match(launch,/включая гостей по ссылке/);
assert.match(launch,/поле «Ваш псевдоним»/);
assert.match(launch,/Само заполнение этого поля не даёт разрешения показывать его всем посетителям/);
assert.match(launch,/Автоматическая проверка распознаёт только часть/);
assert.match(launch,/подтверждённый контакт Telegram можно открыть отдельно для участников конкретной встречи/);
for(const id of ['contacts']){
  const part=html=>html.split('<section id="'+id+'">')[1].split('</section>')[0];
  assert.equal(part(launch),part(edition21));
}
assert.throws(()=>incidentDocuments(launch),/исходную редакцию/);
assert.match(launch,/Проверка инцидентов/);
assert.match(launch,/30 дней после закрытия дела/);
assert.throws(()=>caseDocuments(launch),/исходную редакцию/);
assert.match(launch,/Учёт обращений/);
assert.match(launch,/Просрочка не означает разрешения на удаление/);
assert.throws(()=>deletionDocuments(launch),/исходную редакцию/);
assert.match(launch,/Учёт удаления/);
assert.throws(()=>photoDocuments(launch),/исходную редакцию/);
assert.doesNotMatch(launch,/id="cover"|id="image"|Фото профиля необязательно/);
assert.match(launch,/Удаляем прежние фото/i);
assert.match(launch,/включая связанные снимки/);
assert.doesNotMatch(launch.split('<section id="distribution"')[1].split('</section>')[0],/□ (?:Снимок профиля|Изображение встречи|Отображаемое имя|Отметка о подтверждении Telegram)/);
const client=read(web+assets.find(([,file])=>file.endsWith('.js'))[1]);
assert.doesNotMatch(client,/Подтверждаю и публикую|Оставить эмодзи|Разрешить показ и опубликовать|Условия показа/);
for(const label of ['Добавить фото','Изменить фото','Удалить фото'])assert.ok(client.includes(label));
assert.match(client,/Выбрать эмодзи/);
assert.doesNotMatch(client,/Убрать статус|Выбрать статус|Показать подпись всем|Фото увидят организатор|Эмодзи для ленты/);
assert.match(client,/Как меня найти/);
for(const action of ['Открыть бота','telegramStart','telegramCheck','telegramProof'])assert.ok(client.includes(action));
assert.equal(launch.split('<section id="contacts">')[1].split('</section>')[0],edition17.split('<section id="contacts">')[1].split('</section>')[0]);
assert.throws(()=>visibilityDocuments(launch),/исходную редакцию/);
assert.doesNotMatch(launch,/список участников доступен без входа|галочка рядом с именем видна всем|публичный аватар|всем видны ваши имя/i);
assert.match(launch,/общие активные встречи/);
assert.throws(()=>accessDocuments(launch),/исходную редакцию/);
assert.match(launch,/Каждое включение требует отдельного подтверждения/);
assert.match(launch,/Вернуть доступ/);
assert.doesNotMatch(launch,/Блокировка действует между профилями до удаления одного/);
assert.throws(()=>retentionDocuments(launch),/исходную редакцию/);
assert.match(launch,/№ 24/);
const ownerBlock=page=>page.match(/<section id="seller">[^]*?<\/section>/)[0];
assert.equal(ownerBlock(launch),ownerBlock(edition23).replace('№ 23','№ 24'));
assert.match(launch,/id="retention"/);
assert.match(launch,/Через сутки после окончания показа/);
assert.match(launch,/Встречи, на которые поступили жалобы, исключены/);
assert.doesNotMatch(launch,/автоматический срок удаления не установлен|Записи сохраняются в базе|При очередных запросах кода/);
for(const id of ['contacts','avatar']){
  const section=html=>html.split('<section id="'+id+'"')[1].split('</section>')[0];
  assert.equal(section(edition16),section(edition14));
  assert.notEqual(section(launch),section(edition16));
}
assert.throws(()=>profileAvatarDocuments(launch),/исходную редакцию/);
assert.doesNotMatch(launch,/аватар из (?:вашей )?действующей (?:открытой )?публикации/);
assert.throws(()=>participantPhotoDocuments(launch),/исходную редакцию/);
for(const id of ['agreement','privacy']){
  const section=launch.split('<section id="'+id+'"')[1].split('</section>')[0];
  assert.match(section,/видят только организатор и (те, кто записался|записавшиеся) на эту встречу/);
}
assert.throws(()=>adultDocuments(launch),/исходную редакцию/);
for(const id of ['age','agreement','privacy','complaints','removal']){
  assert.equal(launch.split('id="'+id+'"').length,2);
}
const profileForm=read('reg/src/profile.jsx');
assert.match(profileForm,/login&&<span className="login-age"><DocumentLink id="age">18\+/);
assert.match(profileForm,/name="adult" required checked=\{adult\}/);
assert.match(profileForm,/missingConsent=registration&&\(!adult\|\|!agreement\)/);
assert.doesNotMatch(profileForm,/name="privacy"/);
// Регистрация и действующий профиль используют одну и ту же группу обязательных отметок.
assert.equal(profileForm.match(/<AgeScreen /g)?.length,2);
assert.equal(profileForm.match(/<RegistrationChecks /g)?.length,1);
assert.match(profileForm,/!restricted&&<div className="sheet-actions">\s*<RegistrationChecks \{\.\.\.checks\}/);
assert.equal(current.match(/href="#age"/g)?.length,1);
const oldLayout=read('.data/reg/requisites-v35-before-support.html');
assert.equal(edition35.slice(edition35.indexOf('<section id="rules"')),oldLayout.slice(oldLayout.indexOf('<section id="rules"')));
assert.match(launch,/Мне исполнилось 18 лет/);
assert.match(launch,/Пользователю нет 18 лет/);
assert.doesNotMatch(launch,/Если вы несовершеннолетний/);
const icons=html.match(/<link rel="icon" href="\/favicon[.]ico[^>]+>\s*<link rel="icon" href="\/favicon[.]svg[^>]+>\s*<link rel="apple-touch-icon"[^>]+>/)[0];
assert.equal(participationDocuments(edition10).replace('<link rel="icon" href="data:,">',icons),edition11,
  'Кроме значков, реквизиты и оформление должны остаться прежними');
assert.throws(()=>telegramDocuments(edition10),/исходную редакцию/);
assert.throws(()=>participationDocuments(launch),/исходную редакцию/);
for(const id of ['agreement','contacts','avatar']){
  const pattern=new RegExp('<section id="'+id+'"[^]*?</section>');
  assert.equal(edition10.match(pattern)[0],edition11.match(pattern)[0],id);
}
assert.doesNotMatch(launch,/ответе на опрос|желании встретиться вновь|Контакты, участие и отзывы/);
assert.match(launch,/Ранее оставленные ответы.*Новые ответы не собираем/);
const ui=['api.mjs','rendezvous.jsx','profile.jsx','push-consent.mjs'].map(file=>read('reg/src/'+file)).join('\n');
for(const label of ['MeetingFeedback','feedbackSaved','Как прошла встреча?','Встретились бы ещё раз?'])assert.ok(ui.includes(label));
assert.match(read('reg/rendezvous.css'),/meeting-feedback|feedback-again/);
assert.doesNotMatch(launch,/WhatsApp|Сайт не открывает мессенджер и не передаёт ему контакт/);
assert.equal(launch.split('id="telegram-check"').length,2);
for(const clause of [
  'Вход и регистрация остаются по почте','Проверка не даёт доступа к профилю',
  'не удостоверяет личность','подтверждённое имя Telegram организатора',
  'Код из шести цифр действует до пяти минут','пять попыток','идентификатором чата',
  'Telegram может обрабатывать данные за пределами России',
  'Ранее введённые вручную номера телефонов и имена Telegram больше не показываем участникам',
  'контакт не выдаём','Проверка добровольна','для каждой публикации',
  'Синяя галочка рядом с именем видна владельцу профиля и внутри общей встречи'
])assert.ok(launch.includes(clause),clause);
assert.ok(launch.includes(mailDomains.join(', ')));
assert.match(launch,/буфер обмена/);
assert.doesNotMatch(launch,/зарубежная почтовая служба|Номер виден в ссылке|Переход в мессенджер делает сам участник/);
assert.doesNotMatch(read('reg/src/directions.jsx'),/wa\.me\/|t\.me\/|href=|window\.open|WhatsApp/);
const policy=current.match(/<section id="privacy">[\s\S]*?<\/section>/)[0];
for(const clause of [
  'идентификатор выбранной ленты','Смена ленты в профиле действует только на новые встречи',
  'В профиле свой выбор видите только вы','подтвердите изменения новым кодом из письма',
  'Сайт не запрашивает геолокацию устройства','координаты выбранной точки',
  'Подъезд, этаж и номер комнаты или кабинета','Старый анонимный отклик доступа к уточнениям не даёт',
  'При переходе в 2ГИС','отдельные поля с уточнениями адреса в ссылку не включаются',
  'Черновик привязан к вкладке','На хостинге REG.RU храним до семи последних проверенных архивов','до смены выбора или удаления профиля'
])assert.ok(policy.includes(clause),clause);
assert.match(page,/список участников доступен без входа/);
assert.match(page,/В списке нет ссылок на профили и контактных данных/);
assert.doesNotMatch(page,/ссылка на открытый профиль/);
assert.match(page,/При отмене участия строка исчезает из списка/);
assert.match(page,/Старые анонимные отклики/);
assert.doesNotMatch(page,/без списка имён|до перезагрузки страницы или возврата скрытых/);
assert.doesNotMatch(read('reg/src/profile.jsx'),/publicPhoto|setPublicPhoto/);
assert.doesNotMatch(page,/Показ фото в новых встречах разрешается отдельно на каждом устройстве|отдельно отметьте/);
assert.doesNotMatch(read('reg/src/profile.jsx')+page,/Сделать аватар публичным|AvatarConsent|avatar-consent/);
assert.match(read('reg/src/avatar-editor.jsx'),/type="file"/);
assert.match(page,/зашифрованном cookie/);
assert.match(page,/После выбора фото и сохранения профиля публичный аватар/);
console.log('Проверены документы, бланки, ссылки и проверка выпуска без выгрузки встреч');

// Панель модератора не должна возвращаться в профиль или открываться из старых ссылок.
assert.doesNotMatch(client+page,/Мои жалобы|myReports|#reports|#moderation|Мои данные|Снять все встречи|Удалить профиль|Показать лицензии|\/credits\.html/);
assert.match(client,/Правила и документы/);
const feed=read('reg/src/feed.jsx');
assert.doesNotMatch(feed.slice(feed.indexOf('export function Feed(')),/requisites\.html|feed-documents/);
assert.match(feed,/!profile&&<a className="recommendation-info" href="\/requisites\.html#recommendations"/);
assert.match(launch,/id="recommendations">[\s\S]*?На информационном ресурсе при применении информационных технологий/);
assert.match(read('reg/src/profile.jsx'),/label:'Правила и документы'[^}]*href:'\/requisites\.html'/);
assert.match(client,/Выйти из профиля/);
assert.doesNotMatch(read('reg/src/profile.jsx'),/onReview|onReports|Модерация|\?admin/);
assert.match(client,/Модерация · Тусовка/);
assert.match(client,/Отправить и скрыть/);
assert.match(template,/Сохраните номер обращения/);

assert.doesNotMatch(client+template,/Сохранить фото в профиле на всех устройствах|Этот домен не поддерживается|Подойдёт почта Mail/);
assert.doesNotMatch(read('reg/src/profile.jsx'),/name="syncPhoto"/);
const {publicationAuthor}=await import('../src/identity.js');
const style={name:'Лис',emoji:'🦊',avatarColor:'berry',statusEmoji:'🍊'};
assert.deepEqual(publicationAuthor({...style,photo:'image',photoRevision:2,syncedPhoto:true,publicPhoto:true}),style);
console.log('Проверены публичные подписи, загрузка фото для участников и обновление документов');
