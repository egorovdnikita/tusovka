import {readFileSync, writeFileSync} from 'node:fs';
import Parser from './vendor/parser.cjs';

const read = file => readFileSync(new URL(file,import.meta.url),'utf8');
const parse = code => Parser.parse(code,{ecmaVersion:'latest',sourceType:'module'});
const quote = JSON.stringify;

// Оставляем нативные модули JS. Преобразуем только JSX в вызовы React.createElement.
function compile(code) {
  function render(node) {
    if (node.type==='JSXText') {
      const lines=node.value.replaceAll('\t',' ').split(/\r?\n/);
      const text=lines.map((s,i)=> {
        if(i) s=s.trimStart();
        if(i<lines.length-1) s=s.trimEnd();
        return s;
      }).filter(Boolean).join(' ');
      return text ? quote(text) : '';
    }
    if (node.type==='JSXExpressionContainer')
      return node.expression.type==='JSXEmptyExpression'?'':'('+render(node.expression)+')';
    if (node.type==='JSXElement'||node.type==='JSXFragment') {
      const tag=node.openingElement;
      const name=tag?code.slice(tag.name.start,tag.name.end):'Fragment';
      const props=(tag?.attributes||[]).map(a=>{
        if(a.type==='JSXSpreadAttribute')return '...('+render(a.argument)+')';
        if(a.type!=='JSXAttribute'||!a.name.name)throw Error('Неизвестный атрибут JSX');
        return quote(a.name.name)+':'+(!a.value?'true':a.value.type==='Literal'?quote(a.value.value):render(a.value));
      });
      const args=[/^[a-z]/.test(name)?quote(name):name,props.length?'{'+props.join(',')+'}':'null',
        ...node.children.map(render).filter(Boolean)];
      return 'createElement('+args.join(',')+')';
    }
    // Сохраняем исходный JS между вложенными JSX-выражениями.
    let cursor=node.start, out='';
    const children=Object.values(node).flat().filter(x=>x?.type && typeof x.start==='number').sort((a,b)=>a.start-b.start);
    for(const child of children) {
      if(child.start<cursor)continue;
      out+=code.slice(cursor,child.start)+render(child);
      cursor=child.end;
    }
    return out+code.slice(cursor,node.end);
  }
  const result=render(parse(code)).replace("from './camera.jsx'","from './camera.js'");
  parse(result);
  return result;
}

export function compileApp(){
  return new Map(['app','camera'].map(name=>['assets/'+name+'.js',Buffer.from(compile(read('src/'+name+'.jsx')))]));
}

if(import.meta.main){
  for(const [path,js] of compileApp())writeFileSync(new URL(path,import.meta.url),js);
}
