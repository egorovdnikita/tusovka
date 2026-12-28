// Только проверка на loopback. Вместо облака два локальных адреса, пустая
// SQLite, адаптер D1 и заведомо фиктивные приглашения из тестов.
import {createServer} from 'node:http';
import {once} from 'node:events';
import {adapter} from '../tests/memory-d1.mjs';
import {preview} from './preview.mjs';
import {previewArt} from './preview-art.mjs';
import {boardBundle} from '../deploy/board.mjs';
import {worker,database} from './worker.mjs';
import {createWorker} from '../deploy/worker/worker.mjs';
import {paymentShop} from '../deploy/worker/payments.mjs';
import {paymentSandbox} from './payment-sandbox.mjs';
import {digest} from '../deploy/worker/storage.mjs';

export async function boardPreview({payments=false,yookassa=false,phone,profiles}={}){
  if(payments&&yookassa)throw Error('Выберите один способ проверки оплаты.');
  const sql=database();
  const site='https://example.web.app';
  const env={SITE_ORIGIN:site,MODE:'closed-pilot',PUBLIC_BOARD:'enabled',UPLOADS:'pixels',VISITORS:'enabled',DB:adapter(sql)};
  if(phone)Object.assign(env,{REQUIRE_PROFILE:'enabled',PROFILES:profiles});
  const sandbox=payments?paymentSandbox(sql):null;
  if(sandbox){
    Object.assign(env,{PAYMENTS:'yookassa-test',YOOKASSA_SHOP_ID:sandbox.shop,YOOKASSA_SECRET_KEY:'test_local'});
  }
  if(yookassa){
    Object.assign(env,{PAYMENTS:'yookassa-test',YOOKASSA_SHOP_ID:process.env.YOOKASSA_SHOP_ID,
      YOOKASSA_SECRET_KEY:process.env.YOOKASSA_SECRET_KEY});
    if(!paymentShop(env)){sql.close();throw Error('Нужны идентификатор и тестовый ключ ЮKassa.');}
  }
  // Только на локальном стенде заменяем адрес возврата на адрес текущего процесса.
  const localReturn=(url,options)=>{
    if(options.method!=='POST')return fetch(url,options);
    const data=JSON.parse(options.body);
    data.confirmation.return_url=page+'/'+new URL(data.confirmation.return_url).hash;
    return fetch(url,{...options,body:JSON.stringify(data)});
  };
  const handler=payments||yookassa?createWorker({paymentFetch:sandbox?.transport||localReturn}):worker;
  // Ввод названия тестовой роли начинает новый сеанс даже через 15 минут после старта.
  // Выдача существует только в локальном мосте, не в модуле Worker.
  const roles=new Map(['c'].map(label=>['Bearer '+label.repeat(64),label]));
  sql.exec("INSERT INTO moderators(actor) VALUES('c')");
  let page;
  const bridge=createServer(async(req,res)=>{
    try{
      if(sandbox&&req.url.startsWith('/sandbox/'))return sandbox.handle(req,res,origin,page);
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
      const out=await handler.fetch(new Request('https://api.example.com'+req.url,{
        method:req.method,headers,body:chunks.length?Buffer.concat(chunks):undefined
      }),env);
      const fields=Object.fromEntries(out.headers);
      if(fields['access-control-allow-origin']===site)fields['access-control-allow-origin']=page;
      if(sandbox&&out.status===200&&req.url.endsWith('/promotion')){
        const data=await out.json();
        if(data.url)data.url=origin+'/sandbox/'+new URL(data.url).searchParams.get('orderId');
        return res.writeHead(out.status,fields).end(JSON.stringify(data));
      }
      res.writeHead(out.status,fields).end(Buffer.from(await out.arrayBuffer()));
    }catch{res.writeHead(500).end();}
  }).listen(0,'127.0.0.1');
  await once(bridge,'listening');
  const origin='http://localhost:'+bridge.address().port;
  const bundle=boardBundle(origin,{review:true});
  previewArt(bundle.files);
  if(phone){
    bundle.phone=phone;
    const html=bundle.files.get('index.html').toString().replace('data-deployment="review"','data-deployment="review" data-phone="check" data-fixture="+7 900 000 00 00"');
    bundle.files.set('index.html',Buffer.from(html));
    const csp=bundle.hosting.headers[0].headers.find(h=>h.key==='Content-Security-Policy');
    csp.value=csp.value.replace('connect-src ',"connect-src 'self' ");
  }
  const server=preview(0,bundle);
  await once(server,'listening');
  page='http://127.0.0.1:'+server.address().port;
  return {page,origin,sql,close(){
    for(const srv of [bridge,server]){srv.close();srv.closeAllConnections();}
    sql.close();
  }};
}
if(import.meta.main){
  const demo=await boardPreview({payments:process.argv.includes('--payments'),yookassa:process.argv.includes('--yookassa')});
  console.log('Локальная проверка · '+demo.page+' · пустая временная БД на один запуск.');
  process.once('SIGINT',()=>demo.close());
}
