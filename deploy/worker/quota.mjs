import {Failure} from './storage.mjs';

const minute=60000,day=86400000;

// Все счётчики запроса меняются одним условным оператором. Если хотя бы один
// предел уже достигнут, не расходуем другие (особенно общий запас пилота).
export async function charge(db,actor,now,kind,upload=false){
  const read=kind==='read';
  // Общие гости не расходуют персональный лимит авторов.
  // В любую скользящую секунду попадают максимум пять окон по 250 мс.
  const limits=kind==='tile'
    ?[['tiles:burst',250,5],['tiles:day',day,6000],['tiles:ip:'+actor,minute,360]]
    :kind==='visitor'
    ?[['new:'+actor,minute,4],['new-day:'+actor,day,20],['new:global',minute,20],['new-day:global',day,300]]
    :actor===null ? [['guest:minute',minute,120],['guest:day',day,6000]] : read
    ?[['read:'+actor,minute,60],['daily-read:'+actor,day,600],['day:read',day,12000]]
    :[['write:'+actor,minute,20],['daily-write:'+actor,day,100],['day:write',day,2000]];
  if(kind==='create')limits.push(['create:'+actor,minute,5]);
  if(kind==='report')limits.push(['report:'+actor,minute,8]);
  if(upload)limits.push(['upload:'+actor,minute,3]);
  const args=limits.flatMap(([key,width,max])=>[key,Math.floor(now/width),max]);
  const params=limits.map(()=>'(?,?,?)').join(',');
  const base=`WITH needed(name,window_no,cap) AS (VALUES ${params}),
    denied AS MATERIALIZED (
      SELECT name,minute AS blocked_until FROM needed JOIN budgets ON bucket=name
      WHERE minute>window_no OR (minute=window_no AND used>=cap)
    )`;
  const result=await db.prepare(base+`
    INSERT INTO budgets(bucket,minute,used)
    SELECT name,window_no,1 FROM needed WHERE NOT EXISTS (SELECT 1 FROM denied)
    ON CONFLICT(bucket) DO UPDATE SET minute=excluded.minute,
      used=CASE WHEN budgets.minute=excluded.minute THEN budgets.used+1 ELSE 1 END`).bind(...args).run();
  if(!result.success)throw Error('D1');
  if(result.meta.changes===limits.length)return;
  if(result.meta.changes!==0)throw Error('Не удалось проверить лимиты.');
  const denied=await db.prepare(base+' SELECT name,blocked_until FROM denied').bind(...args).all();
  if(!denied.success)throw Error('D1');
  const wait=denied.results.map(row=>{
    const [,width]=limits.find(([key])=>key===row.name);
    return Math.ceil(((row.blocked_until+1)*width-now)/1000);
  });
  const error=new Failure(429,'Лимит пилота исчерпан. Попробуйте позже.');
  error.retry=Math.max(1,...wait);
  throw error;
}
