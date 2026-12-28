// Только на сервере. Не пишем запрос, ответ провайдера или код в журнал.
export function smsAero({email,apiKey,sender},request=fetch){
  if(!/^[^\s@:]+@[^\s@:]+$/.test(email||'')||!apiKey?.trim()||!sender?.trim())
    throw Error('Нужны логин, ключ SMS Aero и разрешённое имя отправителя.');
  const authorization='Basic '+Buffer.from(email+':'+apiKey).toString('base64');
  async function call(path,params){
    try{
      const res=await request('https://gate.smsaero.ru/v2/'+path,{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
        headers:{Authorization:authorization,Accept:'application/json'},body:new URLSearchParams(params)
      });
      if(res.ok){
        const body=await res.json();
        if(body?.success===true)return body.data;
      }
    }catch{}
    throw Error('SMS Aero не подтвердил запрос.');
  }
  async function send(phone,code){
    if(!/^\+79\d{9}$/.test(phone)||!/^\d{6}$/.test(code))throw Error('Проверьте номер и код.');
    const number=phone.slice(1);
    const data=await call('sms/send',{number,sign:sender,text:'Тусовка. Код входа '+code+'. Никому не сообщайте код.'});
    const receipt=Array.isArray(data)?(data.length===1?data[0]:null):data;
    if(String(receipt?.number)!==number||!/^[1-9]\d*$/.test(String(receipt?.id))||
       ![0,1,3,4].includes(receipt.status))throw Error('Проверьте статус и модерацию SMS Aero.');
    // Шлюз может поставить SMS в очередь. Вход подтверждает только сам пользователь.
  }
  async function check(){
    await call('auth');
    const account=await call('balance');
    if(!Number.isFinite(account?.balance)||account.balance<=0)throw Error('Проверьте баланс SMS Aero.');
  }
  return {send,check};
}
