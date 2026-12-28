// Оформление только локального стенда. Исходники из Figma не входят в сборку сайта.
import {existsSync,readFileSync} from 'node:fs';

export function previewArt(files){
  const style=[...files.keys()].find(name=>name.endsWith('/style.css'));
  if(!style)return;
  const rules=[];
  function image(selector,file,extra){
    const path=new URL('../.data/design/media/small/'+file,import.meta.url);
    if(!existsSync(path))return;
    const type=file.endsWith('.png')?'png':'jpeg';
    const data=readFileSync(path).toString('base64');
    rules.push(selector+'{background-image:url(data:image/'+type+';base64,'+data+')}'+extra);
  }
  ['stories','walk','coffee','fish','uno'].forEach((key,index)=>{
    const selector='.person-avatar[data-scene="'+key+'"]';
    image(selector,'a'+(index+1)+'.jpg',selector+' .face-fallback{visibility:hidden}'+selector+' .face-tag{display:grid}');
  });
  for(const school of ['agatu','aguikki','svfu','ypk','ymk']){
    const selector='.place-mark[data-school="'+school+'"]';
    image(selector,school+'.png',selector+' svg{visibility:hidden}');
  }
  image('.cover.mock-cover','stories.jpg','.hero .cover.mock-cover{display:block;background-size:cover;background-position:center}');
  files.set(style,Buffer.concat([files.get(style),Buffer.from(rules.join('\n'))]));
}
