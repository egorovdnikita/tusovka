import {decodePixels} from '../../src/thumbnail.mjs';
import {validate,Invalid,reasons,boardLastDate} from '../../src/validation.mjs';
import {startsAt} from '../../src/promotion.mjs';
import {jpeg} from '../../server/jpeg.mjs';

const maxPhoto=256*1024;
export const maxBytes=384*1024;
// Для всех статусов, включая ранние отказы, выдачу Set-Cookie и бинарные фото.
export const protection=Object.freeze({
  'Cache-Control':'private, no-store, max-age=0',
  'CDN-Cache-Control':'no-store',
  'Netlify-CDN-Cache-Control':'no-store',
  'Cloudflare-CDN-Cache-Control':'no-store',
  'Vary':'Cookie, Origin','X-Content-Type-Options':'nosniff',
  'Cross-Origin-Resource-Policy':'same-origin','Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; sandbox"
});
export function reply(data,status=200,headers={}){
  const out=new Headers(headers);
  for(const [key,value] of Object.entries(protection))out.set(key,value);
  for(const key of ['ETag','Last-Modified','Expires','Age'])out.delete(key);
  return Response.json(data,{status,headers:out});
}
export class Failure extends Error{
  constructor(status,message){super(message);this.status=status;}
}
export const fail=(status,message)=>{throw new Failure(status,message);};
export const missing=()=>fail(404,'Встреча недоступна или удалена.');
export const conflict=()=>fail(409,'Встреча изменилась. Откройте её заново.');
export const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');

export async function body(req,limit){
  if(!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers.get('content-type')||'')||
     req.headers.has('content-encoding'))fail(415,'Нужен JSON без сжатия.');
  const large=()=>fail(413,'Слишком большой запрос. Уменьшите фото.');
  if(Number(req.headers.get('content-length'))>limit)large();
  const reader=req.body?.getReader();
  if(!reader)fail(400,'Пустой запрос.');
  let size=0;
  const chunks=[];
  for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    if((size+=value.byteLength)>limit){await reader.cancel();large();}
    chunks.push(value);
  }
  try{
    const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await new Blob(chunks).arrayBuffer()));
    if(value && typeof value==='object' && !Array.isArray(value))return value;
  }catch{}
  fail(400,'Некорректный JSON.');
}

export function repository(db,now,grant){
  const bind=(sql,...args)=>db.prepare(sql).bind(...args);
  const first=(...args)=>bind(...args).first();
  // Все изменения заканчиваются WHERE. Отзыв проверяется в том же SQL,
  // даже если тело или изображение обрабатывалось дольше самой сессии.
  // Архивный вариант с cookie использует другую схему без access_grants.
  const validGrant='SELECT 1 FROM session_grants WHERE token_hash=? AND actor=? AND revoked=0 AND issued_at<=? AND expires>?';
  function grantParams(){
    const time=grant.clock();
    return [grant.hash,grant.actor,time,time];
  }
  const guarded=(query,...args)=>grant
    ?bind(query+' AND EXISTS ('+validGrant+')',...args,...grantParams())
    :bind(query,...args);
  async function ensureActive(){
    if(grant&&!await first(validGrant,...grantParams()))fail(401,'Нужен действующий доступ к пилоту.');
  }
  const change=async (...args)=>{
    const result=await guarded(...args).run();
    if(!result.success)throw Error('D1');
    if(!result.meta.changes)await ensureActive();
    return result.meta.changes;
  };
  const select=`SELECT id,info,photo IS NOT NULL AS hasPhoto,version,owner=? AS mine,
    (SELECT count(*) FROM likes WHERE meeting=m.id) AS interest,
    EXISTS(SELECT 1 FROM likes WHERE meeting=m.id AND sid=?) AS liked
    FROM meetings m WHERE blocked=0 AND (listed=1 OR owner=?)`;
  function present(row){
    if(!row)missing();
    const {id,info,version,interest,mine,liked,hasPhoto}=row;
    return {...JSON.parse(info),id,version,interest,mine:!!mine,liked:!!liked,
      photo:hasPhoto?'/api/meetings/'+id+'/photo?v='+version:''};
  }
  const read=async (sid,id)=>present(await first(select+' AND id=?',sid,sid,sid,id));
  async function list(sid){
    const data=await bind(select+' AND (ends>? OR owner=?) ORDER BY created DESC',sid,sid,sid,now,sid).all();
    if(!data.success)throw Error('D1');
    return data.results.map(present);
  }
  // Курсор — идентификатор последней доступной карточки. Скрытый курсор
  // нельзя использовать для выяснения времени создания чужой встречи.
  async function page(sid,before){
    const args=[sid,sid,sid,now,sid];
    let query=select+' AND (ends>? OR owner=?)';
    if(before){
      const row=await first(`SELECT created FROM meetings WHERE id=? AND blocked=0
        AND ((listed=1 AND ends>?) OR owner=?)`,before,now,sid);
      if(!row)missing();
      query+=' AND (created,id)<(?,?)';
      args.push(row.created,before);
    }
    const result=await bind(query+' ORDER BY created DESC,id DESC LIMIT 21',...args).all();
    if(!result.success)throw Error('D1');
    const items=result.results.slice(0,20).map(present);
    return {items,next:result.results.length>20?items.at(-1).id:null};
  }
  // Отдельный слой карты. Даже автору не возвращаем личные записи,
  // контакты, ссылки на чаты, описания и данные жалоб.
  async function mapPage(before){
    const visible="blocked=0 AND listed=1 AND ends>? AND json_type(info,'$.point')='array'";
    const args=[now];
    let query='SELECT id,created,version,info FROM meetings WHERE '+visible;
    if(before){
      const row=await first('SELECT created FROM meetings WHERE '+visible+' AND id=?',now,before);
      if(!row)missing();
      query+=' AND (created,id)<(?,?)';
      args.push(row.created,before);
    }
    // Одна транзакция на страницу. Истечение времени меняет ближайший срок
    // даже без записи в meetings. Личные встречи не участвуют в вычислении.
    const [state,result]=await db.batch([
      bind('SELECT revision,(SELECT MIN(ends) FROM meetings WHERE '+visible+') AS expiry FROM map_state WHERE id=1',now),
      bind(query+' ORDER BY created DESC,id DESC LIMIT 21',...args)
    ]);
    if(!state.success||!result.success)throw Error('D1');
    const {revision,expiry}=state.results[0];
    const stamp=await digest(revision+':'+(expiry??0));
    const items=result.results.slice(0,20).map(({id,version,info})=>{
      const {title,place,point,date,time,theme,community}=JSON.parse(info);
      return {id,version,title,place,point,date,time,theme,community,listed:true};
    });
    return {stamp,items,next:result.results.length>20?items.at(-1).id:null};
  }
  async function photo(sid,id,version,cover=false){
    const row=await first('SELECT photo,version FROM meetings WHERE id=? AND blocked=0 AND ((listed=1 AND ends>?) OR owner=?)',id,now,sid);
    if(!row?.photo || (version!==null && version!==String(row.version)))missing();
    const bytes=new Uint8Array(row.photo);
    if(cover?(bytes.length!==196662||bytes[0]!==66||bytes[1]!==77):bytes[0]!==255)missing();
    return new Response(bytes,{headers:{...protection,'Content-Type':cover?'image/bmp':'image/jpeg'}});
  }
  async function owner(sid,id,version){
    const old=await read(sid,id);
    if(!old.mine)fail(403,'Изменять встречу может только автор.');
    if(String(old.version)!==version)conflict();
    return old;
  }
  async function save(sid,id,version,input,uploads){
    const current=id?await owner(sid,id,version):null;
    const {pixels,keepPhoto,...data}=input;
    if(keepPhoto!==undefined && (keepPhoto!==true||!current?.photo||pixels!==undefined||data.image))
      fail(400,'Проверьте действие с обложкой.');
    if(!uploads&&current?.photo&&!keepPhoto)fail(409,'Изменение встречи с фото временно отключено.');
    if(pixels!==undefined&&uploads!=='pixels')fail(422,'Загрузка обложек отключена.');
    const {image,...fields}=validate(data,now);
    if(grant?.actor.startsWith('visitor:')&&fields.date>boardLastDate(now))
      fail(400,'Выберите дату в пределах 90 дней.');
    if(image&&typeof uploads!=='function')fail(422,'Загрузка фотографий для пилота отключена.');
    let bytes=null;
    if(pixels!==undefined){
      try{bytes=decodePixels(pixels);}catch{fail(400,'Повреждённая обложка. Выберите фото заново.');}
    }
    if(image){
      bytes=jpeg(image,maxPhoto);
      // Доверенный обработчик должен вернуть заново закодированную копию.
      const result=await uploads(bytes);
      if(!(result instanceof Uint8Array)||!result.length||result.length>maxPhoto)
        fail(422,'Обработка фото не пройдена.');
      let binary='';
      for(let i=0;i<result.length;i+=8192)binary+=String.fromCharCode(...result.subarray(i,i+8192));
      bytes=jpeg('data:image/jpeg;base64,'+btoa(binary),maxPhoto);
    }
    const blob=bytes?bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length):null;
    const end=startsAt(fields)+7200000;
    const norm=s=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,' ');
    const duplicate=await digest(JSON.stringify([norm(fields.title),norm(fields.place),end]));
    const values=[JSON.stringify(fields),...(keepPhoto?[]:[blob]),+fields.listed,end,duplicate];
    if(id){
      const updates=await change(`UPDATE OR IGNORE meetings SET info=?,${keepPhoto?'':'photo=?,'}listed=?,ends=?,duplicate=?,version=version+1
        WHERE id=? AND owner=? AND blocked=0 AND version=?
        AND (ends>? OR (SELECT count(*) FROM meetings WHERE owner=? AND ends>?)<50)`,
        ...values,id,sid,Number(version),now,sid,now);
      if(!updates)fail(409,'Конфликт версии или повтор встречи.');
    }else{
      id=crypto.randomUUID();
      const inserted=await change(`INSERT OR IGNORE INTO meetings(info,photo,listed,ends,duplicate,id,owner,created)
        SELECT ?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM meetings)<500
        AND (SELECT count(*) FROM meetings WHERE owner=? AND ends>?)<50`,...values,id,sid,now,sid,now);
      if(!inserted)fail(409,'Такая встреча уже существует или исчерпан лимит пилота.');
    }
    return read(sid,id);
  }
  async function remove(sid,id,version){
    await owner(sid,id,version);
    if(!await change('DELETE FROM meetings WHERE id=? AND owner=? AND version=? AND blocked=0',id,sid,Number(version)))conflict();
  }
  async function like(sid,id,liked){
    const item=await read(sid,id);
    if(!item.listed||startsAt(item)+7200000<=now||typeof liked!=='boolean')fail(400,'Нельзя изменить отметку.');
    if(liked)await change(`INSERT OR IGNORE INTO likes(meeting,sid)
      SELECT id,? FROM meetings WHERE id=? AND listed=1 AND blocked=0 AND ends>?`,sid,id,now);
    else await change('DELETE FROM likes WHERE meeting=? AND sid=?',id,sid);
    return read(sid,id);
  }
  async function report(sid,id,version,reason){
    const item=await read(sid,id);
    if(!item.listed||item.mine||!reasons.includes(reason))fail(400,'Жалоба недопустима.');
    if(version!==String(item.version))conflict();
    const [_,receipt]=await db.batch([
      guarded(`INSERT OR IGNORE INTO reports(meeting,sid,reason,version,created)
        SELECT id,?,?,version,? FROM meetings
        WHERE id=? AND listed=1 AND blocked=0 AND owner<>? AND version=?`,sid,reason,now,id,sid,item.version),
      guarded(`SELECT r.id FROM reports r JOIN meetings m ON m.id=r.meeting
        WHERE r.meeting=? AND r.sid=? AND r.version=? AND m.version=r.version AND m.listed=1 AND m.blocked=0`,id,sid,item.version)
    ]);
    if(!receipt.results.length)await ensureActive();
    return receipt.results[0]||conflict();
  }
  return {list,page,mapPage,photo,read,save,remove,like,report};
}
