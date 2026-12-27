import {fail,conflict} from './storage.mjs';

// Вызов из HTTP всегда передаёт проверенную роль и повторную проверку сессии.
// Без guard доступен только прежний служебный вызов с прямым доступом к БД.
export async function review(db,reportId,expectedVersion,decision,guard){
  if(!Number.isSafeInteger(reportId)||reportId<1||!Number.isSafeInteger(expectedVersion)||
    expectedVersion<1||!['hide','keep','removed','superseded'].includes(decision))fail(400,'Проверьте параметры решения.');
  const state=decision==='removed'?'m.id IS NULL':
    decision==='superseded'?'m.version>r.version':'m.version=r.version AND m.listed=1';
  const selected=`SELECT r.meeting FROM reports r LEFT JOIN meetings m ON m.id=r.meeting
    WHERE r.id=? AND r.decision IS NULL AND r.version=?
    AND ${state}${guard?' AND (m.id IS NULL OR m.owner<>?) AND '+guard.authorized:''}`;
  const args=[reportId,expectedVersion];
  if(guard)args.push(guard.actor,...guard.params);
  const steps=[];
  if(decision==='hide')steps.push(db.prepare(`UPDATE meetings SET blocked=1
    WHERE id IN (${selected}) AND version=?`).bind(...args,expectedVersion));
  const audit=guard?',reviewed_by=?,reviewed_at=?':'';
  const values=guard?[decision,guard.actor,guard.now]:[decision];
  steps.push(db.prepare(`UPDATE reports SET decision=?${audit}
    WHERE meeting IN (${selected}) AND version=? AND decision IS NULL`).bind(...values,...args,expectedVersion));
  const result=await db.batch(steps);
  if(!result.at(-1).meta.changes)conflict();
}
