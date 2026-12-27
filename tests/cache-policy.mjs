import assert from 'node:assert/strict';

// Проверяет заголовки источника. Результат ничего не говорит о настройках внешней CDN.
export function assertNoSharedCache(headers){
  const cache=headers.get('Cache-Control')?.toLowerCase().split(/,\s*/)||[];
  assert.ok(cache.includes('private')&&cache.includes('no-store'));
  assert.ok(!cache.some(d=>/^(public|s-maxage|stale-|immutable|durable)/.test(d)));
  for(const name of ['CDN-Cache-Control','Netlify-CDN-Cache-Control','Cloudflare-CDN-Cache-Control'])
    assert.equal(headers.get(name),'no-store',name);
  for(const name of ['ETag','Last-Modified','Age','Expires'])
    assert.ok(!headers.has(name),name);
}
