import {existsSync,readFileSync} from 'node:fs';

const folder=new URL('./fluent/',import.meta.url);
const icons=JSON.parse(readFileSync(new URL('icons.json',folder),'utf8'));
const source=file=>new URL(file+'.webp',folder);
function image(file){
  return 'url("data:image/webp;base64,'+readFileSync(source(file)).toString('base64')+'")';
}

// Раздаём изображения со своего сайта. Для неподвижного режима браузер
// выбирает отдельный кадр, поскольку CSS не останавливает анимированный WebP.
export function fluentStyles(symbols=Object.keys(icons)){
  const base=readFileSync(new URL('motion.css',folder),'utf8');
  const still=[],motion=[];
  for(const symbol of symbols){
    const file=icons[symbol];
    if(!file)throw Error('Нет значка '+symbol);
    const selector='.fluent-emoji[data-symbol="'+symbol+'"]';
    still.push(selector+'{color:transparent;background-image:'+image(file)+'}');
    if(existsSync(source(file+'.motion'))){
      motion.push(selector+'{background-image:'+image(file+'.motion')+'}');
    }else{
      const effect=['📭','📬','📨','📥','✉️'].includes(symbol)?'mail':symbol==='🔎'?'search':'pulse';
      motion.push(selector+'{animation-name:fluent-'+effect+'}');
    }
  }
  return [base,...still,'@media(prefers-reduced-motion:no-preference){',...motion,'}'].join('\n');
}
