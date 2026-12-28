// Локальная выдача статики и правил заголовков проекта. Это не эмулятор Firebase.
import {createServer} from 'node:http';
import {extname} from 'node:path';
import {verify,hosting} from '../deploy/prepare.mjs';

export function preview(port=0,{files,hosting:rules=hosting,phone}={}){
  const data=new Map([...(files??verify())].map(([file,bytes])=>['/'+file,bytes]));
  const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.woff2':'font/woff2'};
  return createServer((req,res)=>{
    if(phone&&req.url.startsWith('/auth-api/'))return phone(req,res);
    const path=req.url.split('?')[0];
    const file=path==='/'?'/index.html':path;
    if(!['GET','HEAD'].includes(req.method))return res.writeHead(405).end();
    if(!data.has(file))return res.writeHead(404).end();
    res.setHeader('Content-Type',types[extname(file)]||'text/plain');
    for(const rule of rules.headers){
      const pattern=rule.source;
      if(pattern==='**'||pattern===path||(pattern==='/v/**'&&path.startsWith('/v/'))||
        (pattern.startsWith('**/*.')&&path.endsWith(pattern.slice(4)))){
        for(const {key,value} of rule.headers)res.setHeader(key,value);
      }
    }
    res.end(data.get(file));
  }).listen(port,'127.0.0.1');
}
if(import.meta.main){
  const server=preview(4176);
  server.on('listening',()=>console.log('Статическое демо · http://127.0.0.1:'+server.address().port+'/'));
}
