// Общее окно для всех попыток. Первый запрос может завершиться до проверки сеанса.
export async function awaitMaintenance(check,revision,until,delay,clock=()=>performance.now()){
  let session=await check();
  while(session.revision===revision&&
    (session.documentsReady===false||session.retentionReady!==true||session.deletionLogReady!==true)){
    const remaining=until-clock();
    if(remaining<=0)break;
    await delay(Math.min(5000,remaining));
    session=await check();
  }
  return session;
}
