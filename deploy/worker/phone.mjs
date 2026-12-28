// Отдельная сборка для входа по номеру. Даже без переменных окружения
// она не должна переключаться на анонимную публикацию.
import worker from './worker.mjs';

export function phoneWorker(request=fetch){
  return {
    fetch(req,env){
      const site=env.SITE_ORIGIN;
      const secret=env.PROFILE_BRIDGE_TOKEN;
      const profiles={
        async redeem(ticket){
          if(typeof ticket!=='string'||!/^[a-f0-9]{64}$/.test(ticket))return null;
          if(!/^[A-Za-z0-9_-]{43,128}$/.test(secret||''))throw Error('Нет связи с профилями.');
          const result=await request(site+'/internal/redeem',{
            method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},
            body:JSON.stringify({ticket}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(4500)
          });
          if(result.status===403)return null;
          if(!result.ok)throw Error('Сервис профилей недоступен.');
          const user=await result.json();
          if(!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-8[a-f0-9]{3}-[a-f0-9]{12}$/.test(user?.id)||
             typeof user.name!=='string'||typeof user.emoji!=='string')throw Error('Неизвестный профиль.');
          return {id:user.id,name:user.name,emoji:user.emoji};
        }
      };
      return worker.fetch(req,{...env,REQUIRE_PROFILE:'enabled',PROFILES:profiles});
    }
  };
}

export default phoneWorker();
