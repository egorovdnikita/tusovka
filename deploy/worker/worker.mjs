// Закрытый пилот. Публичная статика этот модуль не импортирует.
import {promotionMode,paymentShop,promotionRequest,withPromotions,reconcilePromotions} from './payments.mjs';
import {moderate} from './moderation.mjs';
import {endsAt} from '../../src/promotion.mjs';
import {charge} from './quota.mjs';
import {Invalid} from '../../src/validation.mjs';
import {repository,protection,body,maxBytes,digest,reply,fail,missing,Failure} from './storage.mjs';

const route=/^\/api\/meetings(?:\/([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})(?:\/(photo|interest|reports|promotion))?)?$/;
const allowedHeaders=['authorization','content-type','if-match'];
const empty=()=>new Response(null,{status:204,headers:protection});
const noAccess=()=>fail(401,'Срок доступа истёк или сессия завершена.');
const unavailable=()=>reply({error:'Сервис временно недоступен.'},503);
const single=(input,key)=>{
  if(Object.keys(input).length!==1||!Object.hasOwn(input,key))fail(400,'Недопустимые поля.');
  return input[key];
};

const visitorLifetime=14*86400000;
const visitorsEnabled=env=>env.PUBLIC_BOARD==='enabled'&&env.VISITORS==='enabled';

// В Worker даже у запроса с нулевой длиной может быть поток.
// Проверяем фактические байты без накопления тела в памяти.
async function hasBody(req){
  if(!req.body)return false;
  if(Number(req.headers.get('content-length'))>0)return true;
  const reader=req.body.getReader();
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)return false;
      if(value.byteLength){
        await reader.cancel();
        return true;
      }
    }
  }finally{reader.releaseLock();}
}

async function startVisitor(req,env,now){
  if(!visitorsEnabled(env))missing();
  if(new URL(req.url).search||req.headers.has('authorization')||await hasBody(req))fail(400,'Запрос должен быть пустым.');
  if(req.method==='OPTIONS')return preflight(req,['POST'],'x-tusovka-visitor');
  if(req.method!=='POST')fail(405,'Метод недоступен.');
  if(req.headers.get('x-tusovka-visitor')!=='1')fail(403,'Запрос не разрешён.');
  // На внешнем входе адрес выставляет Cloudflare. Клиент не выбирает автора или роль.
  const ip=req.headers.get('cf-connecting-ip');
  if(!ip||! /^[a-f0-9:.]{3,45}$/i.test(ip))return unavailable();
  const bucket=await digest(Math.floor(now/86400000)+'|'+ip);
  await charge(env.DB,bucket,now,'visitor');
  const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
  const actor='visitor:'+crypto.randomUUID();
  const saved=await env.DB.prepare('INSERT INTO access_grants(token_hash,actor,issued_at,expires) VALUES(?,?,?,?)')
    .bind(await digest(token),actor,now,now+visitorLifetime).run();
  if(!saved.success||saved.meta.changes!==1)return unavailable();
  return reply({token},201);
}

async function grantFor(req,env,now){
  const db=env.DB;
  const match=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.get('authorization')||'');
  if(!match)noAccess();
  const hash=await digest(match[1]);
  const grant=await db.prepare('SELECT actor,expires FROM session_grants WHERE token_hash=? AND revoked=0 AND issued_at<=? AND expires>?')
    .bind(hash,now,now).first();
  if(!grant?.actor)noAccess();
  const visitor=grant.actor.startsWith('visitor:');
  // Временная пауза не должна стирать доступ автора в браузере.
  if(visitor&&!visitorsEnabled(env))fail(503,'Доступ посетителей временно отключён.');
  return {...grant,hash,visitor};
}

function preflight(req,methods,required='authorization'){
  const allowed=required==='authorization'?allowedHeaders:[required];
  const method=req.headers.get('access-control-request-method');
  const requested=(req.headers.get('access-control-request-headers')||'').toLowerCase().split(',').map(h=>h.trim());
  if(!methods.includes(method)||!requested.includes(required)||requested.some(h=>!allowed.includes(h)))
    fail(403,'Запрос не разрешён.');
  const res=empty();
  res.headers.set('Access-Control-Allow-Methods',methods.join(', '));
  res.headers.set('Access-Control-Allow-Headers',allowed.join(', '));
  res.headers.set('Access-Control-Max-Age','300');
  return res;
}
async function dispatch(req,env,clock,processor,paymentFetch,allowMeetingChanges){
  const now=clock();
  const url=new URL(req.url);
  // Отдельное явное включение общей афиши. Старый закрытый режим не меняется.
  // Одна выборка для поиска и ленты, не более 500 встреч в базе пилота.
  if(url.pathname==='/api/visitor')return startVisitor(req,env,now);
  const covers=env.PUBLIC_BOARD==='enabled'&&env.UPLOADS==='pixels';
  const board=/^\/api\/board(?:\/([a-f0-9-]{36})(\/(?:photo|avatar))?)?$/.exec(url.pathname);
  if(board && env.PUBLIC_BOARD==='enabled'){
    if((url.search&&!board[2])||req.body)fail(400,'Афиша не принимает параметры или тело.');
    if(req.method==='OPTIONS')return preflight(req,['GET']);
    if(req.method!=='GET')fail(405,'Метод недоступен.');
    const grant=req.headers.has('authorization')?await grantFor(req,env,now):null;
    const actor=grant?.actor??null;
    await charge(env.DB,actor,now,'read');
    const db=repository(env.DB,now);
    if(board[2]){
      if(!covers||!/^\?v=[1-9]\d{0,14}$/.test(url.search))missing();
      if(board[2]==='/avatar')return db.avatar(board[1],url.search.slice(3));
      return db.photo(actor,board[1],url.search.slice(3),true);
    }
    const present=row=>({...row,photo:covers&&row.photo?'/api/board/'+row.id+'/photo?v='+row.version:''});
    if(board[1]){
      const item=await db.read(actor,board[1]);
      if(!item.mine && (!item.listed||endsAt(item)<=now))missing();
      return reply((await withPromotions(env,[present(item)],actor,now))[0]);
    }
    return reply(await withPromotions(env,(await db.list(actor)).map(present),actor,now));
  }
  if(url.pathname==='/api/review' && env.PUBLIC_BOARD==='enabled'){
    if(url.search)fail(400,'Параметры не поддерживаются.');
    if(req.method==='OPTIONS')return preflight(req,['GET','POST']);
    if(!['GET','POST'].includes(req.method))fail(405,'Метод недоступен.');
    const grant=await grantFor(req,env,now);
    if(grant.visitor)fail(403,'Нет прав модератора.');
    return moderate(req,env.DB,grant,clock);
  }
  if(url.pathname==='/api/session'){
    if(url.search||await hasBody(req))fail(400,'Сессия не принимает параметры или тело запроса.');
    if(req.method==='OPTIONS')return preflight(req,['GET','DELETE']);
    if(!['GET','DELETE'].includes(req.method))fail(405,'Метод недоступен.');
    const {actor,expires,hash,visitor}=await grantFor(req,env,now);
    if(req.method==='GET'){
      await charge(env.DB,actor,now,'read');
      if(visitor)return reply({remainingMs:expires-now,visitor:true});
      const role=env.PUBLIC_BOARD==='enabled'&&await env.DB.prepare('SELECT 1 FROM moderators WHERE actor=?').bind(actor).first();
      return reply({remainingMs:expires-now,...(role?{moderator:true}:{})});
    }
    // Выход доступен даже после исчерпания прикладного лимита.
    const result=await env.DB.prepare('UPDATE access_grants SET revoked=1 WHERE token_hash=? AND revoked=0')
      .bind(hash).run();
    if(!result.success)return unavailable();
    if(result.meta.changes!==1)noAccess();
    return empty();
  }
  const path=route.exec(url.pathname);
  if(!path)missing();
  const [,id,action]=path;
  if(action==='promotion'){
    if(!paymentShop(env))missing();
    if(req.method==='GET'&&await hasBody(req))fail(400,'Проверка не принимает данные платежа.');
    if(url.search)fail(400,'Параметры не поддерживаются.');
    if(req.method==='OPTIONS')return preflight(req,['GET','POST']);
    if(!['GET','POST'].includes(req.method))fail(405,'Метод недоступен.');
    const grant=await grantFor(req,env,now);
    await charge(env.DB,grant.actor,now,'payment');
    return promotionRequest(req,env,id,grant,clock,paymentFetch);
  }
  // Только тесты прежней модели прав включают запись по ID при создании обработчика.
  const itemMethods=allowMeetingChanges?['GET','PUT','DELETE']:['GET'];
  const methods=!id?['GET','POST']:!action?itemMethods:action==='photo'?['GET']:['POST'];
  const {method}=req;
  if(method==='OPTIONS')return preflight(req,methods);
  if(!methods.includes(method))fail(405,'Метод недоступен.');
  const params=url.searchParams;
  const key=method!=='GET'?null:!id?'before':action==='photo'?'v':null;
  if([...params.keys()].some(k=>k!==key)||params.size>1)fail(400,'Проверьте параметры запроса.');
  const cursor=params.get('before');
  if(cursor!==null&&route.exec('/api/meetings/'+cursor)?.[1]!==cursor)fail(400,'Неверный курсор.');
  const {actor,hash}=await grantFor(req,env,now);
  const db=repository(env.DB,now,{actor,hash,clock});
  const uploads=covers?'pixels':env.UPLOADS==='enabled'&&typeof processor==='function'?processor:null;
  const present=item=>covers?{...item,photo:item.photo?'/api/board/'+item.id+'/photo?v='+item.version:''}:uploads?item:{...item,photo:''};
  if(method==='GET'){
    await charge(env.DB,actor,now,'read');
    if(!id){
      const {items,next}=await db.page(actor,cursor);
      return reply({items:items.map(present),next});
    }
    if(!action)return reply(present(await db.read(actor,id)));
    const version=params.get('v');
    if(!uploads||!/^[1-9]\d{0,14}$/.test(version||''))missing();
    return db.photo(actor,id,version,covers);
  }
  // Включаем неудачные попытки. Дневные пределы — собственный бюджет пилота.
  const kind=!id?'create':action==='reports'?'report':'write';
  let input;
  if(!action&&method!=='DELETE'){
    try{input=await body(req,maxBytes);}
    catch(error){await charge(env.DB,actor,now,kind);throw error;}
  }
  await charge(env.DB,actor,now,kind,!!input?.image||input?.pixels!==undefined||input?.author?.pixels!==undefined);
  const version=req.headers.get('if-match')?.match(/^"([1-9]\d{0,14})"$/)?.[1];
  if(id&&action!=='interest'&&!version)fail(428,'Укажите текущую версию встречи.');
  if(action==='reports'){
    return reply(await db.report(actor,id,version,single(await body(req,1024),'reason')));
  }
  if(action==='interest'){
    const liked=present(await db.like(actor,id,single(await body(req,1024),'liked')));
    return reply((await withPromotions(env,[liked],actor,now))[0]);
  }
  if(method==='DELETE'){
    await db.remove(actor,id,version);
    return empty();
  }
  if(input.coverId!==undefined)fail(400,'Обложки прототипа недоступны.');
  if(input.image&&!uploads)fail(422,'Загрузка фотографий отключена.');
  const free=visitorsEnabled(env)&&actor.startsWith('visitor:')&&promotionMode(env)==='free';
  let creationId;
  if(!id&&(env.REQUIRE_PROFILE==='enabled'||env.PROFILES||input.ticket!==undefined)){
    if(!env.PROFILES?.redeem)fail(503,'Подтверждение профиля пока недоступно.');
    if(!input.ticket)fail(403,'Для публикации подтвердите профиль.');
    const profile=await env.PROFILES.redeem(input.ticket);
    if(!profile)fail(403,'Для публикации подтвердите профиль и повторите попытку.');
    delete input.ticket;
    creationId=profile.id;
    input.author={name:profile.name,emoji:profile.emoji,pixels:input.author?.pixels};
  }
  const saved=present(await db.save(actor,id,version,input,uploads,free,creationId));
  if(paymentShop(env)&&actor.startsWith('visitor:')&&saved.listed)saved.checkout='available';
  return reply(saved,id?200:201);
}

// Для общей афиши принимаем только пиксели. Старый режим JPEG требует отдельного обработчика.
/** @param {{processor?: Function, clock?: () => number, paymentFetch?: typeof fetch}} [options] */
export function createWorker({processor,clock=Date.now,paymentFetch=fetch,allowMeetingChanges=false}={}){
  return {
    async scheduled(_event,env){await reconcilePromotions(env,clock,paymentFetch);},
    async fetch(req,env){
    const site=env?.SITE_ORIGIN;
    const validSite=env?.REQUIRE_PROFILE==='enabled'
      ?/^https:\/\/([a-z0-9-]+\.)+[a-z]{2,}$/.test(site)
      :/^https:\/\/[a-z0-9][a-z0-9-]*\.web\.app$/.test(site);
    if(env?.MODE!=='closed-pilot'||!env.DB||!validSite)
      return unavailable();
    if(req.headers.get('origin')!==site||!req.url.startsWith('https://')||req.headers.has('cookie'))
      return reply({error:'Запрос не разрешён.'},403);
    let result;
    try{
      result=await dispatch(req,env,clock,processor,paymentFetch,allowMeetingChanges);
    }catch(error){
      if(error instanceof Failure){
        result=reply({error:error.message},error.status,error.retry?{'Retry-After':String(error.retry)}:{});
      }else if(error instanceof Invalid){
        result=reply({error:error.message},400);
      }else result=unavailable();
    }
    result.headers.set('Access-Control-Allow-Origin',site);
    result.headers.set('X-Tusovka-Promotion',promotionMode(env));
    result.headers.set('Access-Control-Expose-Headers','Retry-After, X-Tusovka-Promotion');
    result.headers.set('Vary','Origin, Authorization, Access-Control-Request-Method, Access-Control-Request-Headers');
    return result;
  }};
}
export default createWorker();
