import {createHash} from 'node:crypto';
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export const workerAddress=origin=>typeof origin==='string' &&
  /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.workers\.dev$/.test(origin);

export function versionPath(assets){
  const hash=createHash('sha256');
  for(const [name,bytes] of assets)hash.update(name).update(bytes);
  return 'v/'+hash.digest('hex').slice(0,20)+'/';
}
