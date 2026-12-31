import {fluentStyles} from './fluent.mjs';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const escape=text=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

// Документы публикуются отдельно. Включаем только используемые переменные Box UI,
// чтобы файл не зависел от имени и срока жизни CSS основного сайта.
function foundation(template){
  const sheet=read('foundation/primitives.css')+read('foundation/theme.css');
  const local=new Set([...template.matchAll(/(--[\w-]+)\s*:/g)].map(m=>m[1]));
  const variables=[...new Set([...template.matchAll(/var\((--[\w-]+)\)/g)].map(m=>m[1]))].filter(name=>!local.has(name));
  function values(theme,device){
    const tokens=new Map();
    for(const [,selector,body] of sheet.matchAll(/([^{}]+)\{([^{}]+)\}/g)){
      if(![':root','[data-theme="'+theme+'"]','[data-device="'+device+'"]','[data-font="sf-pro-rounded"]']
        .some(key=>selector.trim().endsWith(key))) continue;
      for(const [,name,value] of body.matchAll(/(--[\w-]+):\s*([^;]+);/g))tokens.set(name,value);
    }
    function resolve(name){
      if(!tokens.has(name))throw Error('Не найдена переменная Box UI '+name);
      return tokens.get(name).replace(/var\((--[\w-]+)\)/g,(_,ref)=>resolve(ref));
    }
    return new Map(variables.map(name=>[name,resolve(name)]));
  }
  const base=values('light','xs');
  const css=(tokens,previous)=>':root{'+[...tokens].filter(([name,value])=>value!==previous?.get(name))
    .map(([name,value])=>name+':'+value+';').join('')+'}';
  return css(base)+'\n    @media(prefers-color-scheme:dark){'+css(values('dark','xs'),base)+'}\n    '+
    '@media(min-width:1024px){'+css(values('light','lg'),base)+'}';
}

function licenses(){
  const notice=file=>'<pre lang="en">'+escape(read('../assets/'+file+'-LICENSE.txt'))+'</pre>';
  return [
    ['Box-UI','Box UI и Solar','<p>Solar © 480 Design · <a href="https://creativecommons.org/licenses/by/4.0/" rel="noreferrer">CC BY 4.0</a>. Из набора выбраны отдельные иконки. Цвет и размер заданы интерфейсом.</p>'+notice('Box-UI')],
    ['Fluent-Emoji','Microsoft Fluent Emoji',notice('Fluent-Emoji')],
    ['Inter','Inter и Inter Tight','<h3 id="Inter-regular-LICENSE">Inter</h3>'+notice('Inter-regular')+'<h3>Inter Tight</h3>'+notice('Inter')],
    ['React','React, React DOM и Scheduler',notice('React')],
    ['QR','QR Code Generator',notice('QR')]
  ].map(([id,title,body])=>'<section id="'+id+'-LICENSE"><h2>'+title+'</h2>'+body+'</section>').join('\n');
}

// Навигация и оформление текущей страницы. Прежняя разметка остаётся
// воспроизводимой для сверки файла перед обновлением на хостинге.
export function supportLayout(page){
  const rules=page.match(/<a class="action" href="#rules">.*?<\/a>/)?.[0];
  if(!rules||!page.includes('id="age"')||page.includes('href="#age"'))throw Error('Проверьте меню документов');
  const age=rules.replace('#rules','#age').replace('Правила сообщества','Правила 18+');
  return page.replace(rules,rules+'\n        '+age)
    .replace('header a{display:grid;place-items:center;width:var(--size-40);height:var(--size-40);',
      'header a{display:grid;place-items:center;width:calc(var(--size-40) + var(--spacing-4));height:calc(var(--size-40) + var(--spacing-4));margin-inline-start:calc(-1 * var(--spacing-4));')
    .replace('.caption,.space,dt{font-size:', '.caption,.space,dt,#complaints p{font-size:')
    .replace('.contact .button{margin-top:var(--spacing-8)}','.contact .button{margin-top:var(--spacing-24)}');
}

export function renderDocuments(template){
  if(template.split('/* BOX_UI */').length!==2||template.split('<!-- LICENSE_TEXTS -->').length!==2)
    throw Error('Проверьте места вставки стилей и лицензий в документах');
  const fade=read('scroll-fade.css');
  return template.replace('/* BOX_UI */',()=>foundation(template+fade)+'\n'+fade+'\n'+fluentStyles(['📨']))
    .replace('<!-- LICENSE_TEXTS -->',licenses);
}
