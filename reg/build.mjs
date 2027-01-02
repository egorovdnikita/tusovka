import {publicAvatarDocuments} from './public-avatar-documents.mjs';
import {pilotDocuments,pausedBotDocuments,profileSurveyDocuments,hostingDocuments} from './pilot-documents.mjs';
import {organizerDocuments,inlineConsentDocuments} from './organizer-documents.mjs';
import {portraitDocuments} from './portrait-documents.mjs';
import {signatureDocuments} from './signature-documents.mjs';
import {dailyAccessDocuments} from './daily-access-documents.mjs';
import {composerDocuments} from './composer-documents.mjs';
import {guideDocuments} from './guide-documents.mjs';
import {linkDocuments} from './link-documents.mjs';
import {publicPatterns,contactPattern} from '../src/public-fields.mjs';
import {emojiDocuments} from './emoji-documents.mjs';
import {publicationDocuments} from './publication-documents.mjs';
import {incidentDocuments} from './incident-documents.mjs';
import {caseDocuments} from './case-documents.mjs';
import {deletionDocuments} from './deletion-documents.mjs';
import {photoDocuments} from './photo-documents.mjs';
import {visibilityDocuments} from './visibility-documents.mjs';
import {accessDocuments} from './access-documents.mjs';
import {retentionDocuments} from './retention-documents.mjs';
import {profileAvatarDocuments} from './profile-avatar-documents.mjs';
import {participantPhotoDocuments} from './participant-photo-documents.mjs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {schools} from './src/schools.mjs';
import {mailDomains} from './src/email-address.js';
import {fluentStyles} from './fluent.mjs';
import {buildCodeMail} from './mail/build.mjs';
import {adultDocuments} from './adult-documents.mjs';
import {participationDocuments} from './participation-documents.mjs';
import {telegramDocuments} from './telegram-documents.mjs';
import {copyDocuments} from './copy-documents.mjs';
import {contactDocuments} from './contact-documents.mjs';
import {pushConsent} from './src/push-consent.mjs';
import {renderDocuments,supportLayout} from './documents.mjs';
import {build} from 'esbuild';
import {readFileSync,writeFileSync,mkdirSync,existsSync,rmSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {basename,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const origin = process.env.REG_ORIGIN;
if(!/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(origin||'')) throw Error('Нужен REG_ORIGIN вида https://example.com');
const host=new URL(origin).hostname;
// Отдельно от установки PWA, проверки контактов и служебных писем.
const meetingNotifications=false;
const moderatorPin=process.env.REG_MODERATOR_SHA256||'';
if(moderatorPin&&!/^[a-f0-9]{64}$/.test(moderatorPin))throw Error('Проверьте настройку модератора');
const revision=process.env.GITHUB_SHA??'local';
if(!/^[a-f0-9]{40}$/.test(revision)&&!(revision==='local'&&!process.env.GITHUB_ACTIONS))
  throw Error('Не удалось определить версию выпуска');
const sha=value=>createHash('sha256').update(value).digest('hex');
const template=readFileSync('reg/documents.html','utf8');
const edition8=contactDocuments(template);
const previous=copyDocuments(edition8);
const edition10=telegramDocuments(previous);
const edition11=participationDocuments(edition10);
const edition12=adultDocuments(edition11);
const edition13=participantPhotoDocuments(edition12);
const edition14=profileAvatarDocuments(edition13);
const edition15=retentionDocuments(edition14);
const edition16=accessDocuments(edition15);
const edition17=visibilityDocuments(edition16);
const edition18=photoDocuments(edition17);
const edition19=deletionDocuments(edition18);
const edition20=caseDocuments(edition19);
const edition21=incidentDocuments(edition20);
const edition22=publicationDocuments(edition21);
const edition23=emojiDocuments(edition22);
const edition24=linkDocuments(edition23);
const edition25=guideDocuments(edition24);
const edition26=composerDocuments(edition25);
const edition27=dailyAccessDocuments(edition26);
const edition28=signatureDocuments(edition27);
const edition29=portraitDocuments(edition28);
const edition30=organizerDocuments(edition29);
const edition31=inlineConsentDocuments(edition30);
const edition32=pilotDocuments(edition31);
const edition33=pausedBotDocuments(edition32);
const edition34=profileSurveyDocuments(edition33);
const edition35=hostingDocuments(edition34);
const connected=publicAvatarDocuments(edition35);
function version(id,templateSource=template){
  const template=templateSource;
  const start=template.indexOf('<section id="'+id+'"');
  const end=template.indexOf('</section>',start);
  if(start===-1||end===-1)throw Error('Не найден документ '+id);
  return sha(template.slice(start,end+10));
}
const agreement=version('agreement'),privacy=version('privacy'),avatar=version('avatar',connected);
const read=path=>readFileSync(path,'utf8').replaceAll('__REG_HOST__',host)
  .replaceAll('__REG_REVISION__',revision)
  .replaceAll('__MEETING_NOTIFICATIONS__',meetingNotifications?'on':'off')
  .replaceAll('__MAIL_DOMAINS__',JSON.stringify(mailDomains))
  .replaceAll('__LOGIN_MAIL_POLICY__',sha('restricted-v1:'+JSON.stringify([...mailDomains].sort())).slice(0,16))
  .replaceAll('__AGREEMENT_VERSION__',agreement).replaceAll('__PRIVACY_VERSION__',privacy)
  .replaceAll('__AVATAR_VERSION__',avatar)
  .replaceAll('__V8_CONTACTS__',version('contacts',edition8))
  .replaceAll('__V9_CONTACTS__',version('contacts',previous))
  .replaceAll('__V36_PRIVACY__',version('privacy',connected))
  .replaceAll('__V35_AGREEMENT__',version('agreement',edition35))
  .replaceAll('__V35_AVATAR__',version('avatar',edition35))
  .replaceAll('__V35_PRIVACY__',version('privacy',edition35))
  .replaceAll('__V34_PRIVACY__',version('privacy',edition34))
  .replaceAll('__V33_PRIVACY__',version('privacy',edition33))
  .replaceAll('__V32_AGREEMENT__',version('agreement',edition32))
  .replaceAll('__V32_PRIVACY__',version('privacy',edition32))
  .replaceAll('__V32_CONTACTS__',version('contacts',edition32))
  .replaceAll('__V32_AVATAR__',version('avatar',edition32))
  .replaceAll('__V31_AGREEMENT__',version('agreement',edition31))
  .replaceAll('__V31_PRIVACY__',version('privacy',edition31))
  .replaceAll('__V31_CONTACTS__',version('contacts',edition31))
  .replaceAll('__V31_AVATAR__',version('avatar',edition31))
  .replaceAll('__V30_AGREEMENT__',version('agreement',edition30))
  .replaceAll('__V30_PRIVACY__',version('privacy',edition30))
  .replaceAll('__V30_CONTACTS__',version('contacts',edition30))
  .replaceAll('__V30_AVATAR__',version('avatar',edition30))
  .replaceAll('__V29_PRIVACY__',version('privacy',edition29))
  .replaceAll('__V29_CONTACTS__',version('contacts',edition29))
  .replaceAll('__V29_AVATAR__',version('avatar',edition29))
  .replaceAll('__V28_PRIVACY__',version('privacy',edition28))
  .replaceAll('__V28_CONTACTS__',version('contacts',edition28))
  .replaceAll('__V28_AVATAR__',version('avatar',edition28))
  .replaceAll('__V26_PRIVACY__',version('privacy',edition26))
  .replaceAll('__V27_PRIVACY__',version('privacy',edition27))
  .replaceAll('__V27_CONTACTS__',version('contacts',edition27))
  .replaceAll('__V27_AVATAR__',version('avatar',edition27))
  .replaceAll('__V17_AVATAR__',version('avatar',edition17))
  .replaceAll('__V16_AVATAR__',version('avatar',edition16))
  .replaceAll('__V16_CONTACTS__',version('contacts',edition16))
  .replaceAll('__V13_AVATAR__',version('avatar',edition13))
  .replaceAll('__V12_AVATAR__',version('avatar',edition12))
  .replaceAll('__CONTACTS_VERSION__',version('contacts',connected))
  .replaceAll('__PUSH_CONSENT__',sha(JSON.stringify(pushConsent)))
  .replaceAll('__CONTACTS_AGREEMENT__',version('agreement',connected))
  .replaceAll('__CONTACTS_PRIVACY__',version('privacy',connected));
const out='.data/reg';
rmSync(out,{force:true,recursive:true});
mkdirSync(out+'/web',{recursive:true});
const put=(name,content)=>writeFileSync(out+'/web/'+name,content);
const result=await build({entryPoints:['src/app.jsx'],bundle:true,write:false,minify:true,legalComments:'none',
  format:'esm',platform:'browser',target:'es2022',charset:'utf8',jsxFactory:'createElement',jsxFragment:'Fragment',
  loader:{'.svg':'dataurl','.png':'dataurl','.webp':'dataurl'},define:{
    'import.meta.localPreview':'false','import.meta.showSamples':'false'
  },
  plugins:[{name:'reg',setup(b){
    // Сохраняем разрешение относительных импортов общих компонентов из src.
    b.onResolve({filter:/^\.{1,2}\//},a=>{
      const path=resolve(a.resolveDir,a.path);
      if(dirname(path)===resolve('src')&&existsSync('reg/src/'+basename(path)))return {path};
    });
    b.onLoad({filter:/\.(?:js|jsx|mjs)$/},({path})=>{
      const source='reg/src/'+basename(path);
      if(dirname(path)===resolve('src')&&existsSync(source))
        return {contents:read(source),loader:path.endsWith('.jsx')?'jsx':'js',resolveDir:dirname(path)};
    });
  }}]});
const js="if(location.hostname==='www."+host+"')location.replace('"+origin+"/'+location.search+location.hash);\n"+result.outputFiles[0].text;
if(/workers\.dev|firebaseapp|tusovka-online|internal\/redeem|за кофе кто|\/api\/visitor|На стенде/.test(js))throw Error('В выпуск попала другая среда');
const foundation=['primitives','theme','adaptive','controls'].map(file=>read('reg/foundation/'+file+'.css'));
// Маска клавиатуры. На XS вычисляем прозрачность для каждого пикселя.
const keyboardFade=Array.from({length:129},(_,row)=>{
  const t=row/128;
  return 'rgba(0,0,0,'+Number((t*t*(3-2*t)).toFixed(5))+')';
}).join(',');
const css=[...foundation,fluentStyles(),...['style','scroll-fade','forms','events','phone','rendezvous',
  'contact-controls','install','desktop'].map(file=>read('reg/'+file+'.css'))].join('\n')
  .replace('__KEYBOARD_FADE__',keyboardFade)
  .replace(/url\((assets\/[\w-]+\.woff2)\)/g,(_,f)=>'url(data:font/woff2;base64,'+readFileSync(f).toString('base64')+')');
const prefix='tusovka-'+sha(js+css).slice(0,12);
put(prefix+'.js',js);
put(prefix+'.css',css);
const integrity=bytes=>'sha384-'+createHash('sha384').update(bytes).digest('base64');
const icons=`<link rel="icon" href="/favicon.ico?v=2" sizes="16x16 32x32 48x48 96x96">
  <link rel="icon" href="/favicon.svg?v=2" sizes="any" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png?v=2" sizes="180x180">`;
const html=read('reg/index.html').replace('<!-- APP_ICONS -->',icons).replaceAll('__BUNDLE__',prefix)
  .replaceAll('__SHARE_TITLE__','Тусовка — встречи студентов Якутска')
  .replaceAll('__SHARE_DESCRIPTION__','Найди компанию для кофе, учёбы или прогулки. Выбери встречу в студенческой ленте или создай свою.')
  .replaceAll('__SHARE_ALT__','Белая звезда «Тусовки» на голубом фоне')
  .replace('__JS_INTEGRITY__',integrity(js)).replace('__CSS_INTEGRITY__',integrity(css));
put('index.html',html);
writeFileSync(out+'/requisites.html',renderDocuments(read('reg/documents.html')));
const previousPage=contactDocuments(read('reg/documents.html'));
writeFileSync(out+'/requisites-v8.html',renderDocuments(previousPage));
writeFileSync(out+'/requisites-v9.html',renderDocuments(copyDocuments(previousPage)));
const previousContacts=telegramDocuments(copyDocuments(previousPage));
writeFileSync(out+'/requisites-v10.html',renderDocuments(previousContacts));
// На REG.RU редакция 11 уже содержит значки проекта.
const beforeIcons=renderDocuments(participationDocuments(previousContacts));
const emptyIcon='<link rel="icon" href="data:,">';
if(beforeIcons.split(emptyIcon).length!==2)throw Error('Не найден значок документов');
const withIcons=beforeIcons.replace(emptyIcon,icons);
writeFileSync(out+'/requisites-v11.html',withIcons);
const adult=adultDocuments(withIcons);
writeFileSync(out+'/requisites-v12.html',adult);
const withParticipants=participantPhotoDocuments(adult);
writeFileSync(out+'/requisites-v13.html',withParticipants);
const withAvatar=profileAvatarDocuments(withParticipants);
writeFileSync(out+'/requisites-v14.html',withAvatar);
const v15=retentionDocuments(withAvatar);
writeFileSync(out+'/requisites-v15.html',v15);
const v16=accessDocuments(v15);
writeFileSync(out+'/requisites-v16.html',v16);
const v17=visibilityDocuments(v16);
writeFileSync(out+'/requisites-v17.html',v17);
const v18=photoDocuments(v17);
writeFileSync(out+'/requisites-v18.html',v18);
const v19=deletionDocuments(v18);
writeFileSync(out+'/requisites-v19.html',v19);
const v20=caseDocuments(v19);
const v22=publicationDocuments(incidentDocuments(v20));
const v23=emojiDocuments(v22);
const v24=linkDocuments(v23);
const v25=guideDocuments(v24);
const v26=composerDocuments(v25);
const v27=dailyAccessDocuments(v26);
const installed=supportLayout(v27);
const v28=signatureDocuments(v27);
const v29=portraitDocuments(v28);
const v30=organizerDocuments(v29);
const v31=inlineConsentDocuments(v30);
const v32=pilotDocuments(v31);
const v33=pausedBotDocuments(v32);
const v34=profileSurveyDocuments(v33);
const beforeSupport=hostingDocuments(v34);
writeFileSync(out+'/requisites-v34.html',supportLayout(v34));
writeFileSync(out+'/requisites-v33.html',supportLayout(v33));
writeFileSync(out+'/requisites-v32.html',supportLayout(v32));
writeFileSync(out+'/requisites-v31.html',supportLayout(v31));
writeFileSync(out+'/requisites-v30.html',supportLayout(v30));
writeFileSync(out+'/requisites-v29.html',supportLayout(v29));
writeFileSync(out+'/requisites-v28.html',supportLayout(v28));
const v35=supportLayout(beforeSupport);
writeFileSync(out+'/requisites-v35.html',v35);
const currentPage=publicAvatarDocuments(v35);
writeFileSync(out+'/requisites-v35-before-support.html',beforeSupport);
writeFileSync(out+'/requisites-v20.html',v20);
writeFileSync(out+'/requisites-v21.html',incidentDocuments(v20));
writeFileSync(out+'/requisites-v22.html',v22);
writeFileSync(out+'/requisites-v23.html',v23);
writeFileSync(out+'/requisites-v24.html',v24);
writeFileSync(out+'/requisites-v25.html',v25);
writeFileSync(out+'/requisites-v26.html',v26);
writeFileSync(out+'/requisites-v27.html',installed);
writeFileSync(out+'/requisites-contacts.html',currentPage);
// Старые закладки и контракт приёмника сохраняют путь credits.html.
put('credits.html','<!doctype html><html lang="ru"><meta charset="utf-8"><title>Правила и документы</title>'+icons+
  '<meta http-equiv="refresh" content="0;url=/requisites.html#licenses"><a href="/requisites.html#licenses">Лицензии</a></html>');
const header='<?php\ndeclare(strict_types=1);';
const ids=schools.map(s=>s.id);
if(new Set(ids).size!==ids.length||ids.some(id=>!/^[a-z][a-z0-9-]{1,23}$/.test(id)||id==='all'))
  throw Error('Проверьте коды учебных заведений');
const pwa=['favicon.ico','favicon.svg','apple-touch-icon.png','icon-192.png','icon-512.png','social-v1.jpg','manifest.webmanifest','app-sw.js'];
const pack=Object.fromEntries(pwa.map(name=>[name,readFileSync('reg/pwa/'+name).toString('base64')]));
pack['app-sw.js']=Buffer.from(read('reg/pwa/app-sw.js').replace('__FAVICON_SVG__',pack['favicon.svg'])).toString('base64');
const lib=['ReleaseAssets','Security','ProfileAppearance','Portraits','WebPush','Rendezvous','Notices','TelegramBot','TelegramBinding','PhoneBinding','MeetingContacts','AdultAccess','Accounts','Incidents','Casework','Moderation','Participation','Board','storage','CodeEmail','dispatch','DeletionLog','Retention','Backup','RecoveryJournal','Watchdog'].map(name=>{
  const code=read('reg/php/'+name+'.php').replace('__SCHOOL_IDS__',ids.join("','"));
  if(!code.startsWith(header))throw Error('Проверьте заголовок '+name);
  const source=code.slice(header.length).replace('__PUBLIC_PATTERNS__',()=>Object.entries({...publicPatterns,alias:contactPattern})
    .map(([key,value])=>"'"+key+"'=>'~"+value.replaceAll('\\','\\\\').replaceAll("'","\\'").replaceAll('~','\\~')+"~iu'").join(','));
  return name==='CodeEmail'?buildCodeMail(source,foundation[0],foundation[1],pack['icon-192.png']):source;
}).join('\n').replace('__SCHEMA__',read('reg/php/profile.sql')+read('reg/php/schema.sql'));
const bundled=lib.replace('__PWA_PACK__',gzipSync(JSON.stringify(pack)).toString('base64'))
  .replace('__BEFORE_ICONS__',sha(v35.replace(icons,emptyIcon).replaceAll('\r\n','\n').trim()))
  .replace('__LEGACY_ICONS__',sha(beforeSupport.replace(icons,emptyIcon).replaceAll('\r\n','\n').trim()))
  .replace('__BEFORE_SUPPORT__',sha(beforeSupport.replaceAll('\r\n','\n').trim()))
  .replace('__DOCUMENT_SOURCE__',sha(v35.replaceAll('\r\n','\n').trim()))
  .replace('__DOCUMENT_PAGE__',gzipSync(readFileSync(out+'/requisites-contacts.html')).toString('base64'));
writeFileSync(out+'/core.php',header+'\n'+bundled);
const server=read('reg/php/http.php').replaceAll('__MODERATOR_PIN__',moderatorPin).replaceAll('__INDEX_SHA__',sha(html))+bundled+`
if (PHP_SAPI==='cli') exit(runMaintenance($argv));
try { runLive(); }
catch (ApiError $e) { reject($e->getCode(),$e->getMessage(),$e->retryAfter,$e->choices); }
catch (Throwable) { reject(503,'unavailable'); }
`;
// Карта загружается только при открытии, адреса — на шаге выбора места.
const geo=name=>readFileSync('reg/geo/'+name);
const directory=JSON.parse(gunzipSync(geo('catalog.json.gz')));
const streets=JSON.parse(geo('streets.json'));
const houses=JSON.parse(geo('houses.json'));
if(streets.length!==houses.length||streets.length<1000)throw Error('Проверьте соответствие улиц и домов');
const catalog=gzipSync(JSON.stringify({osm:directory,streets,houses}),{level:9});
put('live.php',server.replace('__CITY_CATALOG__',catalog.toString('base64'))
  .replace('__CITY_MAP__',geo('map.json.gz').toString('base64')));
console.log('Сборка REG.RU',prefix);
