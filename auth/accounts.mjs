import {createHmac,randomBytes,randomInt,timingSafeEqual} from 'node:crypto';
import {randomFace,validEmoji} from '../src/identity.js';

const minute=60000,day=1440*minute;
const opaque=()=>randomBytes(32).toString('hex');
export function fail(status,error,retryAfter){
  throw Object.assign(Error(error),{status,error,retryAfter});
}
function details(input,previous){
  const name=typeof input.name==='string'?input.name.trim().replace(/\s+/gu,' '):'';
  if(!name||name.length>40||/[\p{Cc}\p{Cf}]/u.test(name))fail(400,'name');
  return {name,emoji:validEmoji(input.emoji)?input.emoji:previous};
}

// Один экземпляр сервиса с отдельной SQLite. Сетевых вызовов внутри транзакций нет.
export function accounts({db,pepper,send,now=Date.now,dailyLimit}){
  if(!pepper||Buffer.byteLength(pepper)<32||typeof send!=='function'||
    !Number.isSafeInteger(dailyLimit)||dailyLimit<1)throw Error('Проверьте параметры входа.');
  const hash=(purpose,value)=>createHmac('sha256',pepper).update(purpose+'\0'+value).digest('hex');
  const stmt=query=>db.prepare(query);
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (phone TEXT PRIMARY KEY, id TEXT UNIQUE NOT NULL, name TEXT NOT NULL, emoji TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (digest TEXT PRIMARY KEY, phone TEXT NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS challenges (id TEXT PRIMARY KEY, phone TEXT UNIQUE NOT NULL, proof TEXT NOT NULL, expires INTEGER NOT NULL, tries INTEGER NOT NULL, ready INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS publications (ticket TEXT PRIMARY KEY, session TEXT NOT NULL, draft TEXT NOT NULL,
      expires INTEGER NOT NULL, UNIQUE(session,draft));
    CREATE TABLE IF NOT EXISTS sends (phone TEXT NOT NULL, source TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS sends_time ON sends(at);
  `);
  function transaction(fn){
    db.exec('BEGIN IMMEDIATE');
    try{const result=fn();db.exec('COMMIT');return result;}
    catch(error){db.exec('ROLLBACK');throw error;}
  }
  function cleanup(){
    const t=now();
    stmt('DELETE FROM sends WHERE at<=?').run(t-day);
    for(const table of ['sessions','challenges','publications'])stmt('DELETE FROM '+table+' WHERE expires<=?').run(t);
  }
  const lookup=phone=>stmt('SELECT id,name,emoji FROM users WHERE phone=?').get(phone);
  function create(phone,input){
    const {name,emoji=randomFace()}=details(input);
    stmt('INSERT INTO users VALUES(?,?,?,?)').run(phone,opaque(),name,emoji);
    return lookup(phone);
  }
  function session(token){
    if(!/^[a-f0-9]{64}$/.test(token))return;
    return stmt('SELECT phone,expires FROM sessions WHERE digest=? AND expires>?').get(hash('session',token),now());
  }
  function current(token){
    const row=session(token);
    if(!row)return {user:null};
    return {user:lookup(row.phone)??null,expires:row.expires};
  }
  async function start(input,ip){
    if(typeof input.phone!=='string'||!/^\+79\d{9}$/.test(input.phone)||input.consent!==true)fail(400,'phone');
    const phone=hash('phone',input.phone),source=hash('ip',ip);
    const id=opaque(),code=String(randomInt(1000000)).padStart(6,'0');
    transaction(()=>{
      cleanup();
      const {total,perPhone,perIp,last}=stmt(`SELECT count(*) total,
        count(*) FILTER (WHERE phone=?) perPhone, count(*) FILTER (WHERE source=? AND at>?) perIp,
        max(at) FILTER (WHERE phone=?) last FROM sends`).get(phone,source,now()-60*minute,phone);
      if(total>=dailyLimit||perPhone>=5||perIp>=10)fail(429,'limit');
      if(last!=null&&now()-last<48000)fail(429,'wait',Math.ceil((48000-now()+last)/1000));
      stmt('INSERT INTO sends VALUES (?,?,?)').run(phone,source,now());
      stmt('INSERT OR REPLACE INTO challenges VALUES(?,?,?,?,5,0)').run(id,phone,hash(id,code),now()+5*minute);
    });
    try{await send(input.phone,code);}
    catch{stmt('DELETE FROM challenges WHERE id=?').run(id);fail(503,'delivery');}
    if(!stmt('UPDATE challenges SET ready=1 WHERE id=? AND expires>?').run(id,now()).changes)fail(410,'expired');
    return {id,retryAfter:48};
  }
  function verify(input,previous){
    if(typeof input.id!=='string'||typeof input.code!=='string'||!/^\d{6}$/.test(input.code))fail(400,'code');
    if(input.name)details(input);
    const out=transaction(()=>{
      const row=stmt('SELECT * FROM challenges WHERE id=? AND ready=1 AND expires>? AND tries>0').get(input.id,now());
      if(!row)fail(410,'expired');
      if(!timingSafeEqual(Buffer.from(hash(row.id,input.code)),Buffer.from(row.proof))){
        stmt('UPDATE challenges SET tries=tries-1 WHERE id=?').run(row.id);
        return {error:row.tries===1?'expired':'code'};
      }
      stmt('DELETE FROM challenges WHERE id=?').run(row.id);
      const existing=lookup(row.phone);
      const user=existing??(input.name?create(row.phone,input):null);
      const token=opaque(),expires=now()+(user?7*day:5*minute);
      logout(previous);
      stmt('INSERT INTO sessions VALUES(?,?,?)').run(hash('session',token),row.phone,expires);
      return {token,user,expires,created:!existing&&!!user};
    });
    if(out.error)fail(out.error==='code'?400:410,out.error);
    return out;
  }
  function profile(token,input){
    return transaction(()=>{
      const row=session(token);
      if(!row)fail(401,'expired');
      const user=lookup(row.phone);
      if(user){
        if(input.id!==user.id)fail(409,'changed');
        const {name,emoji}=details(input,user.emoji);
        stmt('UPDATE users SET name=?,emoji=? WHERE phone=?').run(name,emoji,row.phone);
      }else{
        if(input.id)fail(409,'changed');
        create(row.phone,input);
        stmt('UPDATE sessions SET expires=? WHERE digest=?').run(now()+7*day,hash('session',token));
      }
      return current(token);
    });
  }
  function logout(token){
    if(token)stmt('DELETE FROM sessions WHERE digest=?').run(hash('session',token));
    return {user:null};
  }
  // В API встреч попадает только одноразовое разрешение, без телефона и cookie.
  function permit(token,{id,draft}){
    const {user}=current(token);
    if(!user||id!==user.id)fail(403,'changed');
    if(typeof draft!=='string'||!/^[a-f0-9-]{36}$/.test(draft))fail(400,'format');
    const ticket=opaque();
    stmt('INSERT OR REPLACE INTO publications VALUES(?,?,?,?)')
      .run(hash('ticket',ticket),hash('session',token),draft,now()+minute);
    return {ticket};
  }
  function redeem(ticket){
    if(typeof ticket!=='string'||!/^[a-f0-9]{64}$/.test(ticket))return null;
    const row=stmt('DELETE FROM publications WHERE ticket=? AND expires>? RETURNING session,draft')
      .get(hash('ticket',ticket),now());
    if(!row)return null;
    const user=stmt('SELECT name,emoji,id FROM users JOIN sessions USING(phone) WHERE digest=? AND expires>?')
      .get(row.session,now());
    if(!user)return null;
    // Одна и та же попытка после потери ответа получает тот же ID встречи.
    const hex=hash('meeting',user.id+':'+row.draft);
    const id=[hex.slice(0,8),hex.slice(8,12),'4'+hex.slice(13,16),'8'+hex.slice(17,20),hex.slice(20,32)].join('-');
    return {id,name:user.name,emoji:user.emoji};
  }
  return {start,verify,profile,current,logout,cleanup,permit,redeem};
}
