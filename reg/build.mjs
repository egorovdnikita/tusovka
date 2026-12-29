import {build} from 'esbuild';
import {mailDomains} from './src/email-address.js';
import {readFileSync,writeFileSync,readdirSync,mkdirSync,existsSync,rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {basename,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const origin = process.env.REG_ORIGIN;
if(!/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(origin||'')) throw Error('Нужен REG_ORIGIN вида https://example.com');
const host=new URL(origin).hostname;
const moderatorPin=process.env.REG_MODERATOR_SHA256||'';
if(moderatorPin&&!/^[a-f0-9]{64}$/.test(moderatorPin))throw Error('Проверьте настройку модератора');
const revision=process.env.GITHUB_SHA??'local';
if(!/^[a-f0-9]{40}$/.test(revision)&&!(revision==='local'&&!process.env.GITHUB_ACTIONS))
  throw Error('Не удалось определить версию выпуска');
const sha=value=>createHash('sha256').update(value).digest('hex');
const template=readFileSync('reg/documents.html','utf8');
function version(id){
  const start=template.indexOf('<section id="'+id+'"');
  const end=template.indexOf('</section>',start);
  if(start===-1||end===-1)throw Error('Не найден документ '+id);
  return sha(template.slice(start,end+10));
}
const agreement=version('agreement'),privacy=version('privacy');
const read=path=>readFileSync(path,'utf8').replaceAll('__REG_HOST__',host)
  .replaceAll('__REG_REVISION__',revision)
  .replaceAll('__AGREEMENT_VERSION__',agreement).replaceAll('__PRIVACY_VERSION__',privacy);
const out='.data/reg';
rmSync(out,{force:true,recursive:true});
mkdirSync(out+'/web',{recursive:true});
const put=(name,content)=>writeFileSync(out+'/web/'+name,content);
const result=await build({entryPoints:['src/app.jsx'],bundle:true,write:false,minify:true,legalComments:'none',
  format:'esm',platform:'browser',target:'es2022',charset:'utf8',jsxFactory:'createElement',jsxFragment:'Fragment',
  loader:{'.svg':'dataurl'},define:{'import.meta.localPreview':'false','import.meta.showSamples':'false'},
  plugins:[{name:'reg',setup(b){
    // Сохраняем разрешение относительных импортов общих компонентов из src.
    b.onResolve({filter:/(?:email(?:-address)?|personal-data)\.(?:jsx|js)$/},a=>({path:resolve('src',basename(a.path))}));
    b.onLoad({filter:/\.(?:js|jsx|mjs)$/},({path})=>{
      const source='reg/src/'+basename(path);
      if(dirname(path)===resolve('src')&&existsSync(source))
        return {contents:read(source),loader:path.endsWith('.jsx')?'jsx':'js',resolveDir:dirname(path)};
    });
  }}]});
const js="if(location.hostname==='www."+host+"')location.replace('"+origin+"/'+location.search+location.hash);\n"+result.outputFiles[0].text;
if(/workers\.dev|firebaseapp|tusovka-online|internal\/redeem|за кофе кто|\/api\/visitor|На стенде/.test(js))throw Error('В выпуск попала другая среда');
const css=read('assets/app.css')+'\n'+read('reg/style.css').replace(/url\((assets\/[\w-]+\.woff2)\)/g,(_,f)=>'url(data:font/woff2;base64,'+readFileSync(f).toString('base64')+')');
const prefix='tusovka-'+sha(js+css).slice(0,12);
put(prefix+'.js',js);
put(prefix+'.css',css);
const integrity=bytes=>'sha384-'+createHash('sha384').update(bytes).digest('base64');
const html=read('reg/index.html').replaceAll('__BUNDLE__',prefix)
  .replace('__JS_INTEGRITY__',integrity(js)).replace('__CSS_INTEGRITY__',integrity(css));
put('index.html',html);
const credits=read('deploy/credits.html').replace(/href="assets\/([\w-]+)\.txt"/g,'href="#$1"')
  .replace('<h1>Лицензии</h1>',`<h1>Лицензии</h1>
  <nav aria-label="Документы">
    <a href="/requisites.html#seller">Реквизиты</a> ·
    <a href="/requisites.html#tariffs">Услуги</a> ·
    <a href="/requisites.html#agreement">Пользовательское соглашение</a> ·
    <a href="/requisites.html#privacy">Политика конфиденциальности</a> ·
    <a href="/requisites.html#rules">Правила сообщества</a> ·
    <a href="/requisites.html#processing">Формы согласий</a> ·
    <a href="/requisites.html#removal">Удаление данных</a> ·
    <a href="/requisites.html#complaints">Жалобы</a> ·
    <a href="/requisites.html#recommendations">Рекомендации</a>
  </nav>`);
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const notices=readdirSync('assets').filter(n=>n.endsWith('-LICENSE.txt')).sort().map(n=>'<section id="'+n.slice(0,-4)+'"><h2>'+n.slice(0,-12)+'</h2><pre style="white-space:pre-wrap;overflow-wrap:anywhere">'+escape(read('assets/'+n))+'</pre></section>').join('\n');
put('credits.html',credits.replace('</main>',notices+'</main>'));
const header='<?php\ndeclare(strict_types=1);';
if(!mailDomains.length||new Set(mailDomains).size!==mailDomains.length||
   !mailDomains.every(domain=>/^[a-z0-9-]+[.]ru$/.test(domain)))throw Error('Проверьте домены почты');
const mailPolicy=sha(JSON.stringify([...mailDomains].sort())).slice(0,16);
const lib=['Security','ProfilePhotos','Accounts','Moderation','Board','storage','dispatch','RemoteBackup','Backup','Watchdog'].map(name=>{
  const code=read('reg/php/'+name+'.php');
  if(!code.startsWith(header))throw Error('Проверьте заголовок '+name);
  return code.slice(header.length).replace('__MAIL_DOMAINS__',JSON.stringify(mailDomains)).replace('__MAIL_POLICY__',mailPolicy);
}).join('\n').replace('__SCHEMA__',read('reg/php/profile.sql')+read('reg/php/schema.sql'));
writeFileSync(out+'/core.php',header+'\n'+lib);
const server=read('reg/php/http.php').replaceAll('__MODERATOR_PIN__',moderatorPin).replace('__INDEX_SHA__',sha(html))+lib+`
if (PHP_SAPI==='cli') exit(runMaintenance($argv));
try { runLive(); }
catch (ApiError $e) { reject($e->getCode(),$e->getMessage(),$e->retryAfter); }
catch (Throwable) { reject(503,'unavailable'); }
`;
put('live.php',server);
console.log('Сборка REG.RU',prefix);
