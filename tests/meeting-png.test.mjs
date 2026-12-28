import test from 'node:test';
import assert from 'node:assert/strict';
import {storyURL,wrapText,qrBounds,codeFor} from '../src/story.mjs';

test('PNG · QR ведёт на открытую встречу без параметров входа и данных профиля',()=>{
  const item={id:'public',version:1,listed:true,author:{name:'Пример'},ticket:'private'};
  const base='https://example.com/?session=private#mine';
  assert.equal(storyURL(item,base),'https://example.com/#meeting-public');
  for(const closed of [{...item,listed:false},{...item,snapshot:true},{listed:false}])
    assert.throws(()=>storyURL(closed,base),/Закрытые/);
});

test('PNG · перенос длинного адреса без потери символов или разрыва составного эмодзи',()=>{
  assert.deepEqual(wrapText('Якутск,   ГУК',7,s=>s.length),['Якутск,','ГУК']);
  const long='1234567890'.repeat(12);
  const rows=wrapText(long,13,s=>s.length);
  assert.equal(rows.join(''),long);
  assert.ok(rows.every(row=>row.length<=13));
  assert.deepEqual(wrapText('1234👩‍💻',5,s=>s.length),['1234','👩‍💻']);
});

test('PNG · QR помещается в подложку после центрирования и уменьшения макета',()=>{
  const n=codeFor('https://example.com/#meeting-'+crypto.randomUUID()).getModuleCount();
  for(const fit of [1,.85,.7]){
    const scale=1080/393,dx=196.5*(1-fit)*scale,dy=116*scale;
    const a=scale*fit,x=275,y=436;
    const {left,top,cell}=qrBounds({a,e:dx,f:dy},x,y,88,n);
    assert.ok(Number.isInteger(cell)&&cell>0);
    for(const [point,origin] of [[left,dx+x*a],[top,dy+y*a]]){
      assert.ok(Number.isInteger(point));
      assert.ok(point-4*cell>=origin-1);
      assert.ok(point+(n+4)*cell<=origin+88*a+1);
    }
  }
});
