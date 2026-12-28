import {test} from 'node:test';
import assert from 'node:assert/strict';
import {boardBundle} from '../deploy/board.mjs';
import {hostingBundle} from '../deploy/hosting.mjs';
import {samples} from '../src/samples.js';

const origin='https://preview.example.workers.dev';
test('Витрина показывает девять локальных встреч без тестового входа и технических подсказок',()=>{
  const {files}=boardBundle(origin,{showSamples:true});
  const html=files.get('index.html').toString();
  const version=html.match(/v\/[a-f0-9]{20}\//)[0];
  const app=files.get(version+'assets/app.js').toString();
  const examples=samples(Date.now());
  assert.equal(examples.length,9);
  for(const item of examples)assert.ok(app.includes(item.title));
  assert.match(html,/data-deployment="board"/);
  assert.doesNotMatch(html,/data-phone=|data-fixture=/);
  assert.match(app,/Сохранить черновик/);
  assert.doesNotMatch(app,/Вход по СМС пока не подключён|Встречи привязаны|Локальный профиль|Телефон не привязан|время вымышлены|Пока можно сохранить черновик|Локальная проверка/);
  assert.match(app,/Примеры/);
  assert.ok(app.includes('· Пример'));
  assert.match(files.get(version+'src/api.mjs').toString(),/if\(!ticket\)throw Error/);
  assert.ok(files.get(version+'src/connection.mjs').toString().includes(origin));
  assert.throws(()=>boardBundle(origin,{phone:true,showSamples:true}),/отключаются/);
});
test('Выпуск не принимает подмену оформления или реквизитов',()=>{
  assert.throws(()=>hostingBundle(origin,Buffer.from(''),Buffer.from('')),/изменились/);
});
