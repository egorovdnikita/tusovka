// Эта имитация доступна только в локальном просмотре с --payments.
// Ни один запрос, включая проверку магазина, не выходит в сеть.
export function paymentSandbox(sql){
  const payments=new Map(),keys=new Map();
  const shop='100500';
  async function transport(address,options){
    const url=new URL(address);
    if(url.origin!=='https://api.yookassa.ru')throw Error('Неизвестный сервис');
    if(url.pathname==='/v3/me')return Response.json({account_id:shop,status:'enabled',test:true});
    if(options.method==='POST'&&url.pathname==='/v3/payments'){
      const key=options.headers['Idempotence-Key'];
      if(!keys.has(key)){
        const id=crypto.randomUUID(),input=JSON.parse(options.body);
        keys.set(key,id);
        payments.set(id,{id,test:true,recipient:{account_id:shop},amount:input.amount,metadata:input.metadata,
          status:'pending',paid:false,confirmation:{type:'redirect',
            confirmation_url:'https://yoomoney.ru/api-pages/v2/payment-confirm/epl?orderId='+id}});
      }
      return Response.json(payments.get(keys.get(key)));
    }
    const payment=payments.get(url.pathname.split('/').pop());
    return payment?Response.json(payment):new Response(null,{status:404});
  }
  function handle(req,res,origin,page){
    if(req.headers.host!==new URL(origin).host)return res.writeHead(403).end();
    const url=new URL(req.url,origin),payment=payments.get(url.pathname.split('/').pop());
    if(!payment)return res.writeHead(404).end();
    const back=page+'/#meeting-'+lookup(payment.metadata.order_id);
    const headers={'Cache-Control':'no-store','Referrer-Policy':'same-origin',
      'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"};
    if(req.method==='POST'){
      if(req.headers.origin!==origin||!['ok','cancel'].includes(url.searchParams.get('result')))return res.writeHead(403).end();
      if(payment.status==='pending'){
        payment.paid=url.searchParams.get('result')==='ok';
        payment.status=payment.paid?'succeeded':'canceled';
        delete payment.confirmation;
      }
      return res.writeHead(303,{...headers,Location:back}).end();
    }
    if(req.method!=='GET')return res.writeHead(405).end();
    if(payment.status!=='pending')return res.writeHead(303,{...headers,Location:back}).end();
    res.writeHead(200,{...headers,'Content-Type':'text/html; charset=utf-8'});
    res.end(`<!doctype html><html lang="ru"><meta charset="utf-8"><title>Тестовая оплата · Тусовки</title>
      <style>body{font:16px system-ui;margin:0;background:#f5f5f5;display:grid;place-items:center;min-height:100vh;color:#191919}
      main{background:white;text-align:center;padding:32px;border-radius:32px;width:min(368px,80vw)}
      h1{font-size:28px;margin:0}p{color:#575757}strong{display:block;font-size:40px;margin:24px}
      button{font:600 16px system-ui;border:0;background:#191919;color:white;border-radius:26px;height:52px;width:100%;cursor:pointer}
      button+button{background:#f5f5f5;color:#191919;margin-top:10px}</style>
      <main><h1>Тестовая оплата</h1><p>Локальная проверка без списания денег</p>
      <strong>${Number(payment.amount.value)} ₽</strong><form method="post">
      <button formaction="?result=ok">Подтвердить тестовый платёж</button><button formaction="?result=cancel">Отменить</button>
      </form></main></html>`);
  }
  const lookup=id=>sql.prepare('SELECT meeting FROM promotion_orders WHERE id=?').get(id).meeting;
  return {transport,handle,shop};
}
