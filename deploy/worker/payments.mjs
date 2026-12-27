// Тестовый магазин ЮKassa. Подтверждение принимаем только через GET из API.
import {designs,quote,startsAt} from '../../src/promotion.mjs';
import {body,reply,fail,missing,conflict} from './storage.mjs';

export function paymentShop(env){
  if(env.PAYMENTS!=='yookassa-test'||env.PUBLIC_BOARD!=='enabled'||env.VISITORS!=='enabled')return;
  if(!/^\d{1,20}$/.test(env.YOOKASSA_SHOP_ID||'')||!/^test_\S+$/.test(env.YOOKASSA_SECRET_KEY||''))return;
  return env.YOOKASSA_SHOP_ID;
}
// Наружу отдаём только режим, без реквизитов и состояния магазина.
export function promotionMode(env){
  if(!env.PAYMENTS||env.PAYMENTS==='disabled')return 'free';
  return paymentShop(env)?'test':'off';
}
const paymentId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(id);
const paymentAmount=order=>({currency:'RUB',value:(order.kopecks/100).toFixed(2)});
const paymentUnavailable=()=>fail(503,'Не удалось проверить оплату. Повторите проверку позже.');
function gateway(env,transport){
  const shop=paymentShop(env);
  if(!shop)missing();
  return async (path,order)=>{
    const headers={Authorization:'Basic '+btoa(shop+':'+env.YOOKASSA_SECRET_KEY)};
    let payload;
    if(order){
      headers['Content-Type']='application/json';
      headers['Idempotence-Key']=order.id;
      payload=JSON.stringify({amount:paymentAmount(order),capture:true,
        confirmation:{type:'redirect',return_url:order.return_url},
        description:order.hours?'Продвижение встречи до '+order.hours+' ч':'Оформление встречи',
        metadata:{order_id:order.id}});
    }
    try{
      const response=await transport('https://api.yookassa.ru/v3/'+path,{
        method:order?'POST':'GET',headers,body:payload,redirect:'error',signal:AbortSignal.timeout(4500)
      });
      if(!response.ok)paymentUnavailable();
      return await response.json();
    }catch{paymentUnavailable();}
  };
}

function matchesOrder(order,payment){
  return paymentId(payment?.id)&&(!order.payment||order.payment===payment.id)&&
    payment.test===true&&payment.recipient?.account_id===order.shop&&payment.metadata?.order_id===order.id&&
    payment.amount?.currency==='RUB'&&payment.amount.value===paymentAmount(order).value;
}
function checkoutUrl(payment){
  if(payment.confirmation?.type!=='redirect')return;
  try{
    const url=new URL(payment.confirmation.confirmation_url);
    if(url.origin==='https://yoomoney.ru'&&!url.username&&!url.password)return url.href;
  }catch{}
}
const orderFields=order=>({state:order.state,design:order.design,hours:order.hours,
  price:order.kopecks/100,until:order.until_ms});
const findOrder=(db,id)=>db.prepare('SELECT * FROM promotion_orders WHERE id=?').bind(id).first();

async function verifyPayment(db,order,request,clock){
  const payment=await request('payments/'+order.payment);
  const now=clock();
  let state='review';
  if(matchesOrder(order,payment)){
    if(payment.status==='canceled'&&payment.paid===false)state='canceled';
    if(payment.status==='pending'&&payment.paid===false)state='pending';
    if(payment.status==='succeeded'&&payment.paid===true){
      const refund=payment.refunded_amount;
      if(refund===undefined||(refund?.currency==='RUB'&&refund.value==='0.00'))state='applied';
      else if(refund?.currency==='RUB'&&refund.value===paymentAmount(order).value)state='refunded';
    }
  }
  if(order.state==='applied'){
    // Повторная сверка не меняет срок. Поздний ответ об ожидании не отменяет успех.
    if(state!=='refunded'&&state!=='review')state='applied';
    await db.prepare("UPDATE promotion_orders SET state=?,checked=? WHERE id=? AND state='applied'")
      .bind(state,now,order.id).run();
  }else if(state==='applied'){
    // Заказ и право на показ — одна строка. Выдача возможна один раз, для той же версии.
    await db.prepare(`UPDATE promotion_orders SET state='applied',applied=?,checked=?,
      until_ms=CASE WHEN hours>0 THEN min(?+hours*3600000,
        (SELECT ends-7200000 FROM meetings WHERE id=promotion_orders.meeting)) ELSE 0 END
      WHERE id=? AND state='pending' AND EXISTS(SELECT 1 FROM meetings m
        WHERE m.id=promotion_orders.meeting AND m.owner=promotion_orders.owner AND m.version=promotion_orders.version
        AND m.blocked=0 AND m.listed=1 AND m.ends>?+7200000)`).bind(now,now,now,order.id,now).run();
    await db.prepare("UPDATE promotion_orders SET state='review',checked=? WHERE id=? AND state='pending'")
      .bind(now,order.id).run();
  }else{
    await db.prepare("UPDATE promotion_orders SET state=?,checked=? WHERE id=? AND state='pending'")
      .bind(state,now,order.id).run();
  }
  const current=await findOrder(db,order.id);
  return {...orderFields(current),...(current.state==='pending'?{url:checkoutUrl(payment)}:{})};
}

async function createTestPayment(env,order,request,clock){
  if(clock()-order.created>=23*3600000){
    await env.DB.prepare("UPDATE promotion_orders SET state='review' WHERE id=? AND state='creating'").bind(order.id).run();
    return orderFields(await findOrder(env.DB,order.id));
  }
  const shop=await request('me');
  if(shop?.account_id!==order.shop||shop.test!==true||shop.status!=='enabled')
    fail(503,'Нужен подключённый тестовый магазин ЮKassa.');
  const payment=await request('payments',order);
  if(!matchesOrder(order,payment)){
    await env.DB.prepare("UPDATE promotion_orders SET state='review' WHERE id=? AND state='creating'").bind(order.id).run();
  }else{
    await env.DB.prepare("UPDATE promotion_orders SET payment=?,state='pending' WHERE id=? AND state='creating'")
      .bind(payment.id,order.id).run();
  }
  const current=await findOrder(env.DB,order.id);
  if(current.state!=='pending')return orderFields(current);
  if(payment.status==='pending'&&payment.paid===false&&current.payment===payment.id&&checkoutUrl(payment))
    return {...orderFields(current),url:checkoutUrl(payment)};
  return verifyPayment(env.DB,current,request,clock);
}

export async function promotionRequest(req,env,id,grant,clock,transport){
  const shop=paymentShop(env),db=env.DB,now=clock();
  if(!shop||!grant.visitor)missing();
  const row=await db.prepare('SELECT info,version FROM meetings WHERE id=? AND owner=? AND listed=1 AND blocked=0')
    .bind(id,grant.actor).first();
  if(!row)missing();
  const meeting=JSON.parse(row.info);
  const request=gateway(env,transport);
  const latest=()=>db.prepare(`SELECT * FROM promotion_orders WHERE shop=? AND meeting=? AND version=? AND owner=?
    ORDER BY (state NOT IN ('canceled','refunded')) DESC,created DESC,rowid DESC LIMIT 1`)
    .bind(shop,id,row.version,grant.actor).first();
  async function respond(data){
    const time=clock();
    if(!await db.prepare('SELECT 1 FROM session_grants WHERE token_hash=? AND actor=? AND revoked=0 AND issued_at<=? AND expires>?')
      .bind(grant.hash,grant.actor,time,time).first())fail(401,'Сессия завершена.');
    if(data.url&&!await db.prepare('SELECT 1 FROM meetings WHERE id=? AND owner=? AND version=? AND listed=1 AND blocked=0 AND ends>?+7200000')
      .bind(id,grant.actor,row.version,time).first())conflict();
    return reply(data);
  }
  if(req.method==='GET'){
    const order=await latest();
    if(!order)return respond({state:'none'});
    if(!['pending','applied'].includes(order.state))return respond(orderFields(order));
    return respond(await verifyPayment(db,order,request,clock));
  }
  if(req.headers.get('if-match')!=='"'+row.version+'"')conflict();
  const choice=await body(req,512);
  if(Object.keys(choice).length!==2||typeof choice.design!=='string'||!Object.hasOwn(designs,choice.design)||
    ![0,6,24].includes(choice.hours)||!(startsAt(meeting)>now))fail(400,'Проверьте вариант выделения.');
  const {design,hours,price}=quote(meeting,choice,now);
  if(!price||choice.hours!==hours)fail(400,'Тариф недоступен.');
  const time=clock();
  await db.prepare(`INSERT INTO promotion_orders(id,shop,meeting,owner,version,design,hours,kopecks,created,return_url,state)
    SELECT ?,?,id,owner,version,?,?,?,?,?,'creating' FROM meetings
    WHERE id=? AND owner=? AND version=? AND listed=1 AND blocked=0 AND ends>?+7200000
      AND EXISTS(SELECT 1 FROM session_grants WHERE token_hash=? AND actor=? AND revoked=0 AND issued_at<=? AND expires>?)
    ON CONFLICT DO NOTHING`).bind(crypto.randomUUID(),shop,design,hours,price*100,time,
      env.SITE_ORIGIN+'/#meeting-'+id,id,grant.actor,row.version,time,grant.hash,grant.actor,time,time).run();
  const order=await latest();
  if(!order||order.design!==design||order.hours!==hours||order.kopecks!==price*100)
    fail(409,'Встреча изменилась или уже выбран другой тариф. Обновите карточку.');
  if(order.state==='creating')return respond(await createTestPayment(env,order,request,clock));
  if(order.state==='pending')return respond(await verifyPayment(db,order,request,clock));
  return respond(orderFields(order));
}

// Одна выборка на всю ленту. Номера заказов и ссылки на оплату не выдаём.
export async function withPromotions(env,items,actor,now){
  const shop=paymentShop(env);
  if(!shop||!items.length)return items;
  const result=await env.DB.prepare(`SELECT o.meeting,o.design,o.hours,o.applied,o.until_ms,o.state,o.version
    FROM promotion_orders o JOIN meetings m ON m.id=o.meeting AND m.version=o.version AND m.owner=o.owner
    WHERE o.shop=? AND m.blocked=0 AND m.listed=1 AND m.ends>? AND
    (o.state='applied' OR (o.owner=? AND o.state IN ('creating','pending','review')))`).bind(shop,now,actor).all();
  const orders=new Map(result.results.map(o=>[o.meeting,o]));
  return items.map(item=>{
    const order=orders.get(item.id);
    if(item.mine&&actor?.startsWith('visitor:')&&item.listed&&startsAt(item)>now)item.checkout='available';
    if(!order||order.version!==item.version||!item.listed)return item;
    if(item.mine)item.checkout=order.state;
    if(order.state==='applied')Object.assign(item,{design:order.design,hasDesign:true,
      promotedAt:order.applied,promotedUntil:order.until_ms});
    return item;
  });
}

export async function reconcilePromotions(env,clock,transport){
  const shop=paymentShop(env);
  if(!shop||env.MODE!=='closed-pilot')return;
  const now=clock(),request=gateway(env,transport);
  const {results}=await env.DB.prepare(`SELECT * FROM promotion_orders WHERE shop=? AND
    ((state='pending' AND checked<?) OR (state='applied' AND checked<? AND applied>?))
    ORDER BY checked LIMIT 10`).bind(shop,now-60000,now-3600000,now-7*86400000).all();
  for(const order of results){
    try{await verifyPayment(env.DB,order,request,clock);}
    catch{await env.DB.prepare('UPDATE promotion_orders SET checked=? WHERE id=? AND checked<?').bind(now,order.id,now).run();}
  }
}
