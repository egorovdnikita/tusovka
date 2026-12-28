import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {isIP} from 'node:net';
import {isAbsolute} from 'node:path';
import {accounts,fail} from './accounts.mjs';
import {timingSafeEqual} from 'node:crypto';
import {smsAero} from './sms.mjs';

async function read(req){
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))fail(415,'format');
  const chunks=[];
  let length=0;
  for await(const chunk of req){
    if((length+=chunk.length)>2048)fail(413,'format');
    chunks.push(chunk);
  }
  try{
    const data=JSON.parse(Buffer.concat(chunks));
    if(data&&typeof data==='object'&&!Array.isArray(data))return data;
  }catch{}
  fail(400,'format');
}

export function authHandler(service,origin,bridge){
  const local=/^http:\/\/127\.0\.0\.1:\d+$/.test(origin);
  if(!local&&(!origin.startsWith('https://')||new URL(origin).origin!==origin))throw Error('Нужен HTTPS origin.');
  const key=local?'local_phone_'+new URL(origin).port:'__Host-tusovka_phone';
  return async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Type','application/json; charset=utf-8');
    try{
      if(req.headers.host!==new URL(origin).host)fail(403,'origin');
      if(req.url==='/internal/redeem'){
        const provided=Buffer.from(req.headers.authorization||'');
        const expected=Buffer.from('Bearer '+bridge);
        if(!bridge||req.method!=='POST'||req.headers.origin||req.headers.cookie||
           provided.length!==expected.length||!timingSafeEqual(provided,expected))fail(403,'origin');
        const user=service.redeem((await read(req)).ticket);
        if(!user)fail(403,'expired');
        return res.end(JSON.stringify(user));
      }
      if(req.headers.origin!==origin)fail(403,'origin');
      if(req.method!=='POST')fail(405,'method');
      const input=await read(req);
      const token=(req.headers.cookie||'').split(/;\s*/).find(x=>x.startsWith(key+'='))?.slice(key.length+1);
      let out;
      switch(req.url){
        case '/auth-api/start': {
          const ip=local?req.socket.remoteAddress:req.headers['x-real-ip'];
          if(!isIP(ip))fail(503,'unavailable');
          out=await service.start(input,ip);
          break;
        }
        case '/auth-api/verify': out=service.verify(input,token);break;
        case '/auth-api/publication': out=service.permit(token,input);break;
        case '/auth-api/session': out=service.current(token);break;
        case '/auth-api/profile': out=service.profile(token,input);break;
        case '/auth-api/logout': out=service.logout(token);break;
        default: fail(404,'missing');
      }
      const {token:issued,...body}=out;
      if(issued||req.url==='/auth-api/logout'||req.url==='/auth-api/profile'){
        const value=issued||(out.expires?token:'');
        const ttl=out.expires?Math.max(0,Math.ceil((out.expires-Date.now())/1000)):0;
        res.setHeader('Set-Cookie',key+'='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+ttl+(local?'':'; Secure'));
      }
      res.end(JSON.stringify(body));
    }catch(e){
      const known=Number.isInteger(e.status)&&typeof e.error==='string';
      res.writeHead(known?e.status:500).end(JSON.stringify(known?{error:e.error,retryAfter:e.retryAfter}:{error:'unavailable'}));
    }
  };
}

function provider(env){
  return smsAero({email:env.SMS_AERO_EMAIL,apiKey:env.SMS_AERO_KEY,sender:env.SMS_SENDER});
}

export function config(env){
  const {AUTH_DB,AUTH_ORIGIN,AUTH_PEPPER,PROFILE_BRIDGE_TOKEN,SMS_DAILY_LIMIT}=env;
  const dailyLimit=Number(SMS_DAILY_LIMIT);
  if(!/^https:\/\/([a-z0-9-]+\.)+[a-z]{2,}$/.test(AUTH_ORIGIN||'')||!AUTH_DB||!isAbsolute(AUTH_DB)||
      !Number.isSafeInteger(dailyLimit)||dailyLimit<1||Buffer.byteLength(AUTH_PEPPER||'')<32||
      !/^[A-Za-z0-9_-]{43,128}$/.test(PROFILE_BRIDGE_TOKEN||'')||AUTH_PEPPER===PROFILE_BRIDGE_TOKEN)
    throw Error('Проверьте HTTPS-домен, отдельную БД, лимит и два разных серверных секрета.');
  const sms=provider(env);
  return {file:AUTH_DB,origin:AUTH_ORIGIN,pepper:AUTH_PEPPER,bridge:PROFILE_BRIDGE_TOKEN,dailyLimit,sms};
}

if(import.meta.main){
  if(process.argv.length===3&&process.argv[2]==='--check'){
    await provider(process.env).check();
    console.log('SMS Aero принял тестовый запрос, баланс положительный. Отправка, модерация и доставка не проверены.');
  }else{
    if(process.argv.length!==2||process.env.AUTH_ENABLE!=='yes')throw Error('Отправка отключена.');
    const {file,origin,pepper,bridge,dailyLimit,sms}=config(process.env);
    process.umask(0o077);
    const service=accounts({db:new DatabaseSync(file),pepper,send:sms.send,dailyLimit});
    const handler=authHandler(service,origin,bridge);
    service.cleanup();
    setInterval(service.cleanup,60000).unref();
    createServer({requestTimeout:10000},handler).listen(8789,'127.0.0.1');
  }
}
