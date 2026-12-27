// Только проверка на loopback. Вместо облака два локальных адреса, пустая
// SQLite, адаптер D1 и заведомо фиктивные приглашения из тестов.
import {createServer} from 'node:http';
import {once} from 'node:events';
import {adapter} from '../tests/memory-d1.mjs';
import {preview} from './preview.mjs';
import {boardBundle} from '../deploy/board.mjs';
import {worker,database} from './worker.mjs';
import {digest} from '../deploy/worker/storage.mjs';

export async function boardPreview(){
  const sql=database();
  const site='https://example.web.app';
  const env={SITE_ORIGIN:site,MODE:'closed-pilot',PUBLIC_BOARD:'enabled',UPLOADS:'pixels',VISITORS:'enabled',DB:adapter(sql)};
  // Ввод названия тестовой роли начинает новый сеанс даже через 15 минут после старта.
  // Выдача существует только в локальном мосте, не в модуле Worker.
  const roles=new Map(['c'].map(label=>['Bearer '+label.repeat(64),label]));
  sql.exec("INSERT INTO moderators(actor) VALUES('c')");
  let page;
  const bridge=createServer(async(req,res)=>{
    try{
      if(req.headers.host!==new URL(origin).host||req.headers.origin!==page||req.headers.cookie||!req.url.startsWith('/api/'))
        return res.writeHead(403).end();
      const role=roles.get(req.headers.authorization);
      if(role&&req.method==='GET'&&req.url==='/api/session'){
        const now=Date.now();
        sql.prepare('INSERT OR REPLACE INTO access_grants(token_hash,actor,issued_at,expires) VALUES(?,?,?,?)')
          .run(await digest(role.repeat(64)),role,now,now+900000);
      }
      const headers=new Headers({Origin:site,'CF-Connecting-IP':'192.0.2.7'});
      for(const name of ['x-tusovka-visitor','authorization','content-type','if-match','access-control-request-method','access-control-request-headers'])
        if(req.headers[name])headers.set(name,req.headers[name]);
      const chunks=[];
      let size=0;
      for await(const chunk of req){
        if((size+=chunk.length)>400000)return res.writeHead(413).end();
        chunks.push(chunk);
      }
      const out=await worker.fetch(new Request('https://api.example.com'+req.url,{
        method:req.method,headers,body:chunks.length?Buffer.concat(chunks):undefined
      }),env);
      const fields=Object.fromEntries(out.headers);
      if(fields['access-control-allow-origin']===site)fields['access-control-allow-origin']=page;
      res.writeHead(out.status,fields).end(Buffer.from(await out.arrayBuffer()));
    }catch{res.writeHead(500).end();}
  }).listen(0,'127.0.0.1');
  await once(bridge,'listening');
  const origin='http://localhost:'+bridge.address().port;
  const server=preview(0,boardBundle(origin,{review:true}));
  await once(server,'listening');
  page='http://127.0.0.1:'+server.address().port;
  return {page,origin,sql,close(){
    for(const srv of [bridge,server]){srv.close();srv.closeAllConnections();}
    sql.close();
  }};
}
if(import.meta.main){
  const demo=await boardPreview();
  console.log('Локальная проверка · '+demo.page+' · пустая временная БД на один запуск.');
  process.once('SIGINT',()=>demo.close());
}
