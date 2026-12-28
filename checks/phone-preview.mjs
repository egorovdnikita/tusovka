// Изолированный стенд. Только вымышленный номер, временная БД и перехват в памяти.
import {DatabaseSync} from 'node:sqlite';
import {accounts} from '../auth/accounts.mjs';
import {authHandler} from '../auth/server.mjs';
import {boardPreview} from './board-preview.mjs';

export async function phonePreview(receive){
  const db=new DatabaseSync(':memory:');
  const service=accounts({db,pepper:'test fixture only, never use for deployment',dailyLimit:10,
    async send(phone,code){
      if(phone!=='+79000000000')throw Error('Только тестовый номер.');
      receive(code);
    }});
  let handler;
  const preview=await boardPreview({profiles:{redeem:service.redeem},phone:(req,res)=>handler(req,res)});
  handler=authHandler(service,preview.page);
  return {...preview,close(){preview.close();db.close();}};
}
if(import.meta.main){
  const demo=await phonePreview(code=>console.log('Только для локальной проверки · '+code));
  console.log('Локальная проверка без отправки СМС · '+demo.page+'/');
  process.once('SIGINT',()=>demo.close());
}
