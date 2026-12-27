// Загружаем ровно тот модуль и SQL, которые выпускает сборщик. Без сети и готовых артефактов.
import {DatabaseSync} from 'node:sqlite';
import {dashboard} from '../deploy/dashboard.mjs';

const bundle=dashboard();
const source=Buffer.from(bundle.get('worker.js')).toString('base64');
export const {default:worker}=await import('data:text/javascript;base64,'+source);

export function database(file=':memory:'){
  const db=new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=2000;');
  if(!db.prepare('PRAGMA user_version').get().user_version){
    db.exec('BEGIN IMMEDIATE');
    const schema=bundle.get('schema.sql');
    for(const statement of schema.split(/^-- \d+$/m))if(statement.trim())db.exec(statement);
    db.exec('PRAGMA user_version=2; COMMIT;');
  }
  return db;
}
