import test from 'node:test';
import assert from 'node:assert/strict';
import {boardPreview} from '../checks/board-preview.mjs';

for(const payments of [false,true]){
  const expected=payments?'test':'free';
  test('Локальный мост передаёт режим '+expected+' через CORS без флага в HTML',async t=>{
    const demo=await boardPreview({payments});
    t.after(()=>demo.close());
    const html=await (await fetch(demo.page)).text();
    assert.match(html,/data-deployment="review"/);
    assert.doesNotMatch(html,/data-test-payments/);
    const reply=await fetch(demo.origin+'/api/board',{headers:{Origin:demo.page}});
    assert.equal(reply.status,200);
    assert.equal(reply.headers.get('Access-Control-Allow-Origin'),demo.page);
    assert.match(reply.headers.get('Access-Control-Expose-Headers'),/X-Tusovka-Promotion/);
    assert.equal(reply.headers.get('X-Tusovka-Promotion'),expected);
    assert.deepEqual(await reply.json(),[]);
  });
}
