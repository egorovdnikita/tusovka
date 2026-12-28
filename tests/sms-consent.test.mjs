import test from 'node:test';
import assert from 'node:assert/strict';
import {smsPage} from '../deploy/sms-consent.mjs';
import {smsConsent} from '../src/sms-consent.js';
import {boardBundle} from '../deploy/board.mjs';

test('Образец согласия показывает условия без сбора номеров, отправки и предвыбранной отметки',()=>{
  const page=smsPage('<a href="mailto:owner@example.com">Контакт</a>').toString();
  assert.ok(page.includes(smsConsent));
  assert.match(page,/СМС|Согласие/);
  assert.match(page,/только сервисные/);
  assert.match(page,/СТОП.+mailto:owner@example.com/);
  assert.match(page,/type="checkbox"/);
  assert.match(page,/button type="button" disabled/);
  assert.doesNotMatch(page,/<script|<form|checked|type="tel"|auth-api|https?:/i);
  assert.throws(()=>smsPage(''),/адрес/);
  const {files}=boardBundle('https://test.example.workers.dev',{phone:true});
  const js=[...files].find(([name])=>name.endsWith('/assets/app.js'))[1].toString();
  assert.ok(js.includes(smsConsent)&&js.includes('/sms.html#terms'));
});
