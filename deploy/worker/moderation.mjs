import {review} from './review.mjs';
import {body,fail,reply} from './storage.mjs';
import {charge} from './quota.mjs';

// Роль и срок приглашения перепроверяются в той же операции, что и решение.
// Нельзя по жалобе прочитать новую версию, частный текст или личность заявителя.
const authorized=`EXISTS (SELECT 1 FROM access_grants a JOIN moderators r ON r.actor=a.actor
  WHERE a.token_hash=? AND a.actor=? AND a.revoked=0 AND a.issued_at<=? AND a.expires>?)`;
export async function moderate(req,db,{actor,hash},clock){
  const grant=()=>{const now=clock();return [hash,actor,now,now];};
  if(!await db.prepare('SELECT 1 WHERE '+authorized).bind(...grant()).first())fail(403,'Нет прав для проверки жалоб.');
  await charge(db,actor,clock(),req.method==='GET'?'read':'write');
  if(req.method==='GET'){
    const result=await db.prepare(`SELECT r.id,r.reason,r.version,r.meeting,m.photo IS NOT NULL AS hasPhoto,
      CASE WHEN m.id IS NULL THEN 'removed'
           WHEN m.version<>r.version OR m.listed=0 THEN 'superseded'
           ELSE 'current' END AS state,
      CASE WHEN m.listed=1 AND m.version=r.version THEN m.info END AS info
      FROM reports r LEFT JOIN meetings m ON m.id=r.meeting
      WHERE r.decision IS NULL AND (m.id IS NULL OR m.owner<>?) AND ${authorized}
      ORDER BY r.created,r.id LIMIT 20`).bind(actor,...grant()).all();
    if(!result.success)throw Error();
    return reply(result.results.map(({info,meeting,hasPhoto,...row})=>{
      if(!info)return row;
      const {title,description,place,host,group,theme}=JSON.parse(info);
      return {...row,title,description,place,host,group,...(hasPhoto?{photo:true,meeting,theme}:{})};
    }));
  }
  const input=await body(req,512);
  const {id,version,decision}=input;
  if(Object.keys(input).length!==3)fail(400,'Проверьте решение.');
  await review(db,id,version,decision,{actor,now:clock(),authorized,params:grant()});
  return reply({reviewed:true});
}
