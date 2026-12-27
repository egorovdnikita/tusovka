import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';

// Только интерфейс D1 для используемых SQL-операций. Инфраструктуру Cloudflare
// и сетевое окружение этот адаптер не воспроизводит.
export function memoryD1(t,migration){
  const sql=new DatabaseSync(':memory:');
  sql.exec('PRAGMA foreign_keys=ON;');
  sql.exec(readFileSync(migration,'utf8'));
  t.after(()=>sql.close());
  return {DB:adapter(sql),sql};
}
export function adapter(sql){
  return {
    prepare(query){
      const statement=sql.prepare(query);
      return {bind(...values){
        const args=values.map(v=>v instanceof ArrayBuffer?new Uint8Array(v):v);
        return {
          first(){
            const row=statement.get(...args);
            if(row?.photo)row.photo=Array.from(row.photo);
            return row||null;
          },
          run(){return {success:true,meta:statement.run(...args)};},
          all(){return {success:true,results:statement.all(...args)};},
          execute(){return query.trimStart().startsWith('SELECT')?this.all():this.run();}
        };
      }};
    },
    batch(steps){
      sql.exec('BEGIN IMMEDIATE');
      try{const output=steps.map(s=>s.execute());sql.exec('COMMIT');return output;}
      catch(error){sql.exec('ROLLBACK');throw error;}
    }
  };

}
