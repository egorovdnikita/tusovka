import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {choiceIndex,choiceOffset,desktopSection,menuIndex,noticePosition,scrollEdges,noticeTone,viewportBox} from '../src/layout.mjs';
import {districts,feeds,inCommunity,loadCommunity} from '../src/communities.mjs';
assert.deepEqual(viewportBox({height:360,offsetTop:112,scale:1},722,722),{height:360,top:112,bottom:250,keyboard:true});
assert.deepEqual(viewportBox({height:360,offsetTop:0,scale:1},360,722),{height:360,top:0,bottom:0,keyboard:true});
assert.deepEqual(viewportBox({height:722,offsetTop:-2,scale:1},722,722),{height:722,top:0,bottom:0,keyboard:false});
assert.equal(viewportBox({height:360,offsetTop:112,scale:2},722,722),null);
assert.equal(viewportBox(undefined,722,722),null);
const side={top:0,left:972,width:560,bottom:1080};
assert.deepEqual(noticePosition(side,null,null,1080),{center:1252,bottom:0,width:560});
assert.equal(noticePosition(side,{top:984},null,1080).bottom,96);
assert.equal(noticePosition(side,{top:984},{height:680,offsetTop:20},1080).bottom,380);
assert.equal(noticePosition(side,{top:610},{height:680,offsetTop:20},1080).bottom,470);
assert.equal(choiceIndex('ArrowLeft',0,4),0);
assert.equal(choiceIndex('ArrowRight',3,4),3);
assert.equal(choiceIndex('ArrowRight',1,4),2);
assert.equal(choiceIndex('End',0,4),3);
assert.equal(choiceIndex('Home',2,4),0);
assert.equal(choiceIndex('Enter',1,4),undefined);
assert.equal(choiceIndex('ArrowLeft',-1,0),undefined);
const rail={left:100,right:660};
assert.equal(choiceOffset({left:125,right:205},rail,68),-43);
assert.equal(choiceOffset({left:280,right:380},rail,68),0);
assert.equal(choiceOffset({left:565,right:660},rail,68),68);
assert.equal(menuIndex('ArrowUp',0,3),2);
assert.equal(menuIndex('ArrowDown',2,3),0);
assert.equal(menuIndex('Home',1,3),0);
assert.equal(menuIndex('End',0,3),2);
assert.equal(menuIndex('Escape',0,3),undefined);
assert.equal(menuIndex('ArrowUp',0,0),undefined);
assert.deepEqual(scrollEdges(0,0),{before:false,after:false});
assert.deepEqual(scrollEdges(0,60),{before:false,after:true});
assert.deepEqual(scrollEdges(15,60),{before:true,after:true});
assert.deepEqual(scrollEdges(59.8,60),{before:true,after:false});
for(const [message,emoji,expected] of [
  ['Ссылка скопирована','🔗','success'],['Встреча недоступна','🔗','alert'],
  ['Место скопировано','📍','success'],['Укажи место встречи','📍','alert'],
  ['Встреча скрыта','🙈','success'],['Скрыто до перезагрузки','🙈','warning'],
  ['Встреча завершена','🏁','info'],['Условия изменились','📄','warning'],
  ['Проверяем вход…','⏳','info'],['Лимит писем исчерпан','⏳','alert'],
  ['Фото не загрузилось','📷','alert'],['Фото не сохранилось','📷','warning']
])assert.equal(noticeTone(message,emoji),expected,message);
const read=path=>readFileSync('reg/'+path,'utf8');
assert.equal(new Set(feeds.map(feed=>feed.name)).size,feeds.length);
assert.equal(new Set(feeds.map(feed=>feed.id)).size,feeds.length);
assert.ok(feeds.every(feed=>feed.name&&feed.about&&feed.address));
assert.ok(feeds.filter(feed=>feed.section==='Вузы').length>=8);
assert.ok(feeds.filter(feed=>feed.section==='Колледжи').length>=25);
const bundled=readFileSync('.data/reg/web/'+readdirSync('.data/reg/web').find(f=>f.endsWith('.js')),'utf8');
// Встречей делятся по ссылке, в том числе при недоступном буфере обмена.
for(const label of ['Скопировать ссылку','Скопируй ссылку','Ссылка скопирована','Пожаловаться','Прекратить показ','Скрыть подпись','Показать ник и аватарку всем','Показать аватарку всем','Показать ник и эмодзи в ленте','Эмодзи','Запросить новый код','Отказаться от участия']){
  assert.ok(bundled.includes(label),label);
}
assert.equal(desktopSection('#mine',{personal:true}),'#mine');
assert.equal(desktopSection('#create',{editing:true}),'#create');
assert.equal(desktopSection('#mine',{mobile:true,personal:true}),'');
assert.equal(desktopSection('#create',{mobile:true,editing:true}),'');
assert.equal(desktopSection('#create',{editing:true,joining:true}),'');
assert.equal(desktopSection('#mine',{personal:true,onboarding:true}),'');
assert.equal(desktopSection('#communities',{editing:true}),'');
assert.equal(desktopSection('#meeting-1',{}),'');
const desktop=read('desktop.css');
const shell=read('src/app.jsx');
assert.match(desktop,/@media\(min-width:1024px\)/);
assert.match(desktop,/\.desktop-nav\s*\{[^}]*position:fixed;[^}]*right:calc\(50% \+ var\(--column\)\/2/);
assert.match(desktop,/#side:not\(\[data-page\]\)\s*\{[^}]*margin:auto/);
assert.match(shell,/<DesktopNav [^>]*inert=\{dialog\}/);
assert.match(shell,/role=\{dialog\?'dialog':section\?'main':undefined\} aria-modal=\{dialog\|\|undefined\}/);
assert.match(shell,/dialog&&<div className="panel-shade"/);
assert.match(shell,/if\(!dialog\|\|e.key!=='Tab'/);
assert.match(desktop,/\.layout:has\(#side\[data-page\]\) #feed\{visibility:hidden/);
assert.match(read('src/profile.jsx'),/mobile&&<CreateButton/);
assert.match(read('src/create-button.jsx'),/family=\{current\?'neutral':'static'\}/);
assert.match(desktop,/\.profile-content>\.empty-state\{flex:1 0 auto;margin:0/);
assert.doesNotMatch(desktop,/\.profile-summary\s*\{|\.profile-summary \.person-avatar/);
assert.match(desktop,/#form\[data-stage=composer\] \.create-actions\{align-items:center/);
assert.doesNotMatch(desktop,/#form\[data-stage=composer\][^{]*\{flex:0/);
assert.doesNotMatch(read('src/feed.jsx'),/square-academic-cap|>Тусовка<\/button>/);
assert.match(shell,/className="panel-shade"[^>]*onClick=\{protectForm\?undefined:close\}/);
assert.match(shell,/mobile&&!open&&<nav id="dock"/);
assert.doesNotMatch(read('src/motion.jsx'),/columnShift/);
const composer=read('src/editor.jsx');
// Владелец видит свой аватар целиком. Состав открытой подписи проверяется отдельно в portraits.php.
const signatureRow=composer.slice(composer.indexOf('function PublicSignature('),composer.indexOf('function formWarning('));
assert.match(signatureRow,/<Avatar person=\{person\}\/>/);
assert.match(composer,/<PublicSignature person=\{user\}/);
assert.match(composer,/role="switch" className="contact-switch" name="organizer"/);
assert.doesNotMatch(composer,/BottomSheet|<Checkbox|Разрешить показ и опубликовать/);
assert.doesNotMatch(composer,/needsApproval&&!approved|organizer-consent-label" required/);
assert.doesNotMatch(bundled,/Добавить в сторис|Сторис вручную|Скачать картинку|Скачать PNG|Готовим приглашение|navigator\.canShare|navigator\.share\(/);
assert.ok(feeds.every(feed=>!('mark' in feed)));
assert.doesNotMatch(bundled,/place-mark|schoolMarks|reg\/marks/);
assert.doesNotMatch(read('src/feed.jsx'),/CommunityMark|<img/);
for(const file of ['src/location-picker.jsx','src/directions.jsx']){
  assert.ok(read(file).includes("'Комната или кабинет'"));
  assert.doesNotMatch(read(file),/Квартира, комната/);
}
assert.ok(bundled.includes('На информационном ресурсе применяются рекомендательные технологии'));
assert.ok(bundled.includes('/requisites.html#recommendations'));
for(const label of ['Номер обращения','Жалоба уже принята','Скопировать номер','Вернуть встречу в ленту']){
  assert.ok(bundled.includes(label),label);
}
const server=readFileSync('.data/reg/core.php','utf8');
const ids=server.match(/const COMMUNITIES=\[([^\]]+)\]/)[1].split(',').map(id=>id.slice(1,-1));
assert.deepEqual(ids,['all',...feeds.map(feed=>feed.id)]);
assert.equal(feeds[0].name,'СВФУ');
assert.deepEqual(feeds.filter(f=>f.section==='Вузы').slice(0,3).map(f=>f.id),['svfu','agatu','aguikki']);
assert.deepEqual(feeds.filter(f=>f.section==='Колледжи').slice(0,3).map(f=>f.id),['ymk','ypk','yakit']);
assert.match(read('src/feed.jsx'),/feeds\.filter\(place=>place\.section===section\)/);
assert.doesNotMatch(read('src/location-picker.jsx')+read('src/editor.jsx'),/schoolForAddress|autoSchool|CommunityList|currentFeed/);
assert.match(read('src/profile.jsx'),/<SchoolField choice=/);
assert.match(read('src/app.jsx'),/if\(account.checking\)return location.hash==='#mine'[\s\S]*?Проверяем вход…[\s\S]*?if\(account.user\?\.ageStatus\)/);
assert.match(read('src/profile.jsx'),/if\(locked\|\|incomplete\|\|missingConsent/);
assert.match(read('src/profile.jsx'),/Проверить условия/);
assert.match(read('src/profile.jsx'),/Не удалось сохранить\. Повтори позже\./);
assert.equal(read('src/profile.jsx').match(/name="nickname"/g)?.length,1);
assert.match(read('src/profile.jsx'),/name="nickname" label="Ваш псевдоним" example="Например, Алина К."/);
assert.match(read('src/profile.jsx'),/<CommunityList current=\{choice\} profile/);
assert.doesNotMatch(read('src/editor.jsx'),/PublicationNote|legal-note|requisites\.html#(?:distribution|rules)/);
assert.doesNotMatch(read('forms.css'),/legal-note|publication-links/);
const schoolRows=read('style.css').match(/^\.communities button\{([^}]+)\}/m)[1];
assert.match(schoolRows,/border-radius:var\(--rounding-none\)/);
assert.match(schoolRows,/background:var\(--system-color-transparent\)/);
// В карточке время видно целиком. Сокращаем только адрес и только визуально.
const cardsCss=read('style.css');
assert.match(cardsCss,/\.event-meta\{[^}]*white-space:nowrap/);
assert.match(cardsCss,/\.event-meta time\{[^}]*flex:none/);
assert.match(cardsCss,/\.event-place\{[^}]*min-width:0[^}]*overflow:hidden[^}]*text-overflow:ellipsis/);
assert.match(read('src/cards.jsx'),/className="event-place" title=\{place\}>\{place\}/);
assert.match(read('src/detail.jsx'),/<span>\{item\.place\}<\/span>/);
assert.match(schoolRows,/padding-block:/);
assert.doesNotMatch(schoolRows,/padding(?:-inline)?:/);
assert.doesNotMatch(read('style.css'),/\.school-scroll \.communities button\[aria-pressed=true\]/);
assert.ok(read('index.html').includes('<title>Тусовка · '+feeds[0].name+'</title>'));
const originalStorage=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
try{
  let selected;
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>selected}});
  for(const id of [null,'all','unknown',...districts.map(d=>d.id)]){
    selected=id;
    assert.equal(loadCommunity(),feeds[0]);
    assert.equal(inCommunity({community:id},id),false);
    assert.ok(feeds.every(feed=>!inCommunity({community:id},feed.id)));
    assert.equal(inCommunity({community:'svfu',district:id},id),false);
    assert.equal(inCommunity({community:'svfu',district:id},'svfu'),true);
  }
  for(const feed of feeds){
    selected=feed.id;
    assert.equal(loadCommunity(),feed);
    assert.deepEqual(feeds.filter(f=>inCommunity({community:feed.id},f.id)),[feed]);
  }
}finally{
  if(originalStorage)Object.defineProperty(globalThis,'localStorage',originalStorage);
  else delete globalThis.localStorage;
}
// esbuild раскрывает <> в локальную переменную Fragment даже в редко открываемых состояниях.
for(const file of readdirSync('reg/src').filter(name=>name.endsWith('.jsx'))){
  const source=read('src/'+file);
  if(source.includes('<>'))assert.match(source,/import\s*\{[^}]*\bFragment\b[^}]*\}\s*from/,file);
}
const css=['style','scroll-fade','forms','events'].map(name=>read(name+'.css')).join('\n');
// В обоих состояниях профиля общий gap входит в отступ перед кнопкой.
assert.match(css,/\.profile-summary\s*\{[^}]*gap:var\(--gap\)/);
// Многострочный адрес расширяет только верхнюю часть панели, причину 18+ не скрываем.
assert.match(read('src/detail.jsx'),/toggleAttribute\('data-multiline'/);
assert.match(css,/:has\(\.event-location \[data-multiline\]\) \.event-actions\{padding-block-start:var\(--size-36\)/);
assert.match(read('src/meeting-menu.jsx'),/commonReasons\.slice\(0,-1\),ageReason,commonReasons\.at\(-1\)/);
assert.match(read('src/meeting-menu.jsx'),/data-compact-reasons=\{!onLogin&&reason!==ageReason/);
assert.match(css,/\.report-sheet\[data-compact-reasons\] \.radio-option\{min-height:var\(--size-44\)/);
assert.match(css,/\.profile-identity\+\.profile-edit\s*\{[^}]*margin-top:calc\(var\(--spacing-xs\) - var\(--gap\)\)/);
// В ожидании ответа лоадер — прямой потомок панели встречи или профиля.
assert.match(css,/\.screen-loader\s*\{[^}]*width:var\(--size-28\);height:var\(--size-28\)/);
assert.doesNotMatch(css,/#side\s*>\s*\*\s*\{[^}]*width:\s*var\(--column\)/,
  'Ширина мобильной колонки не должна растягивать круглый лоадер');
const participants=read('src/participants.jsx');
const row=participants.slice(participants.indexOf('function ParticipantRow('),participants.indexOf('export function ParticipantList('));
assert.match(row,/<li className="participant-row"/);
assert.doesNotMatch(row,/<(?:a|button)\b|\bonClick\b|\btabIndex\b|\brole=|data-box-control|#(?:mine|person-)/);
assert.doesNotMatch(css,/\.participant-row:(?:active|hover)/);
assert.match(read('src/detail.jsx'),/function OrganizerCard/);
assert.doesNotMatch(read('src/detail.jsx'),/go\(toProfile\)/);
const builtStyles=readFileSync('.data/reg/web/'+readdirSync('.data/reg/web').find(name=>name.endsWith('.css')),'utf8');
const fade=builtStyles.match(/mask-image:linear-gradient\((rgba\(0,0,0,0\),rgba[^;]+?)\);/);
assert.ok(fade,'Маска клавиатуры не собрана');
const stops=[...fade[1].matchAll(/rgba\(0,0,0,([.\d]+)\)/g)].map(match=>Number(match[1]));
assert.equal(stops.length,129);
stops.forEach((alpha,index)=>{
  const t=index/128;
  assert.ok(Math.abs(alpha-t*t*(3-2*t))<0.00001);
});
const vars=css+['primitives','theme','adaptive','controls'].map(name=>read('foundation/'+name+'.css')).join('\n');
const declared=new Set([...vars.matchAll(/(--[\w-]+)\s*:/g)].map(m=>m[1]));
for(const [,name] of css.matchAll(/var\((--[\w-]+)\)/g))assert.ok(declared.has(name),'Не найден токен '+name);
for(const file of ['app','product','sheets','person','profile','detail','meeting-menu','avatar-editor']){
  const text=read('src/'+file+'.jsx');
  assert.doesNotMatch(text,/onClick=\{\(\)=>alert\(/);
}
// Размер кнопок шапки не должен затрагивать аватар и размеры меню.
assert.match(css,/#close,\.context-menu>button\{width:var\(--size-l\);height:var\(--size-l\)/);
assert.match(css,/\.emoji-grid\s*\{[^}]*justify-content:space-between;gap:var\(--gap\)/);
const arrivalCSS=read('rendezvous.css');
assert.doesNotMatch(arrivalCSS,/\.rendezvous::before|\.rendezvous\s*\{[^}]*(?:position:\s*(?:sticky|fixed)|box-shadow:)/);
assert.match(arrivalCSS,/#detail:has\(>\.rendezvous\)[^{]*\{\s*padding-bottom:var\(--bottom\);background:var\(--page\)/);
assert.match(css,/\.participant-status\s*\{[^}]*justify-content:center[^}]*padding-block:var\(--inset\)/);
assert.match(read('src/rendezvous.jsx'),/className="rendezvous" data-actions/);
assert.match(read('src/participants.jsx'),/selected.blocked\?'Доступ возвращён':'Доступ закрыт'/);
assert.match(read('src/participation-limit.jsx'),/replacing&&!selected\?'Уже две встречи':'Заменить встречу\?'/);
assert.match(css,/body:has\(\.sheet-layer\) \.notification/);
assert.doesNotMatch(css+read('src/detail.jsx')+read('src/product.jsx'),/participation-notice|--notice-space/);
assert.doesNotMatch(css,/\.sheet-body\s*\{[^}]*box-shadow|data-over-mail/);
assert.match(css,/\.sheet-stage\s*\{\s*--sheet-inset:var\(--spacing-2xs\)/);
assert.match(css,/\.sheet-body\s*\{[^}]*border-radius:var\(--rounding-3xl\)/);
assert.match(css,/\.code-digit\[data-focus=true\]\{--field-fill:var\(--interaction-neutral-grayscale-soft-fill-active\)/);
assert.match(css,/--bottom-fade:transparent 22%[^;]*7\.2%,transparent\) 50%/);
// Базовый отступ действия и 32 px прокрутки после последнего поля.
assert.match(css,/--feed-bottom:calc\(var\(--safe-bottom\) \+ var\(--spacing-2xs\)\)/);
assert.match(css,/--clearance:calc\(var\(--reserved\) \+ var\(--size-32\)\)/);
assert.match(css,/\.event-row\[data-own\]\{padding:var\(--inset\) var\(--spacing-s\)/);
assert.match(css,/\.sheet-body \.product-button\[data-family=neutral\]\{\s*--control-neutral-fill:var\(--interaction-neutral-grayscale-soft-fill-default\)/);
assert.doesNotMatch(read('install.css'),/\.install-sheet ol\s*\{[^}]*background/);
assert.match(read('src/verification.jsx'),/compact\?'Получить новый код':'Запросить новый код'/);
// Фон всех модальных окон задаёт один токен. Поле и кнопки внутри остаются видимыми.
assert.deepEqual([...css.matchAll(/--sheet-fill:([^;}]+)/g)].map(m=>m[1]),['var(--surface)']);
assert.match(css,/\.emoji-picker\{\s*--form-control-fill:var\(--surface-base-fill-layer-subtle\)/);
assert.match(css,/\.school-picker \.chip\[data-family=neutral\]\{--control-neutral-fill:var\(--surface-base-fill-layer-subtle\)/);
assert.doesNotMatch(css,/\[data-searching=true\][^{]*\.panel-controls[^{]*\{[^}]*visibility:hidden/);
assert.match(css,/prefers-reduced-motion:reduce/);
assert.match(read('src/sheets.jsx'),/background.inert=true/);
assert.match(read('src/sheets.jsx'),/background.inert=false/);
assert.match(read('src/app.jsx'),/dark.addEventListener\('change',syncContrast\)/);
console.log('Проверены положения уведомлений, края прокрутки, клавиатурное меню, шторки и токены тем');

// Значки в интерфейсе работают без внешнего хостинга. В статичном режиме
// используем отдельный кадр. Само по себе animation:none не остановит WebP.
const {fluentStyles}=await import('../fluent.mjs');
const manifest=JSON.parse(read('fluent/icons.json'));
const styles=fluentStyles();
const boundary=styles.lastIndexOf('@media(prefers-reduced-motion:no-preference)');
assert.ok(boundary>0);
const still=styles.slice(0,boundary),moving=styles.slice(boundary);
for(const [symbol,file] of Object.entries(manifest)){
  const key='data-symbol="'+symbol+'"]{';
  assert.ok(still.includes(key+'color:transparent;background-image:'),symbol);
  assert.ok(moving.includes(key+'background-image:')||moving.includes(key+'animation-name:'),symbol);
  const image=readFileSync('reg/fluent/'+file+'.webp');
  assert.equal(image.toString('ascii',8,12),'WEBP');
  assert.ok(!image.includes('ANIM'),file);
  if(moving.includes(key+'background-image:')){
    const clip=readFileSync('reg/fluent/'+file+'.motion.webp');
    assert.ok(clip.includes('ANIM')&&clip.includes('ANMF'),file);
  }
}
assert.doesNotMatch(still+moving,/https?:\/\//);
for(const file of ['person','avatar-editor'])assert.doesNotMatch(read('src/'+file+'.jsx'),/FluentEmoji/);
console.log('Проверены значки Fluent, анимации, статичные кадры и исключение аватаров');
