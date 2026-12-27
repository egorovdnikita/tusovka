import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validate,Invalid,boardLastDate} from '../src/validation.mjs';
import {examples} from '../src/meetings.mjs';
import {cityExamples,localPlaces} from '../src/communities.mjs';
import {ended} from '../src/experience.mjs';
import {bitmap,side} from '../src/thumbnail.mjs';

const now=Date.parse('2030-01-01T14:59Z');
const event={title:'Шахматы',place:'Парк',community:'all',date:'2030-01-02',time:'00:00',listed:false};
test('Пустая афиша сохраняет ориентиры и не выдаёт демонстрационные встречи',()=>{
  assert.deepEqual([...examples,...cityExamples],[]);
  assert.equal(localPlaces.length,17);
});
test('Время Якутска, видимость, точка и проверка полей',()=>{
  const saved=validate(event,now);
  assert.equal(saved.listed,false);
  assert.equal(saved.theme,'games');
  assert.equal(boardLastDate(now),'2030-04-01');
  assert.equal(ended(saved,now+121*60000),true);
  assert.equal(ended(saved,now+120*60000),false);
  for(const change of [{point:[10,100]},{listed:1},{group:'https://example.com'},{host:'a\nb'},
    {date:'2030-02-30'},{date:'2030-01-01'},{coverId:'demo'},{owner:true}])
    assert.throws(()=>validate({...event,...change},now),Invalid);
});
test('Обложка собирается из квадратного массива пикселей',()=>{
  const data=new Uint8Array(side*side*3);
  assert.deepEqual(bitmap(data).subarray(54),data);
  assert.throws(()=>bitmap(data.subarray(1)));
});
