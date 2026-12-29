import assert from 'node:assert/strict';
import {normalizeEmail,supportedEmail,mailDomains} from '../src/email-address.js';

const expected=['mail.ru','bk.ru','inbox.ru','list.ru','internet.ru','yandex.ru','ya.ru','rambler.ru','ro.ru'];
assert.deepEqual([...mailDomains].sort(),expected.sort());
for(const domain of expected){
  const email='test+alias@'+domain;
  assert.equal(normalizeEmail(' '+email.toUpperCase()+' '),email);
  assert.equal(supportedEmail(email.toUpperCase()),true);
  for(const invalid of ['sub.'+domain,domain+'.example.com','not'+domain,domain+'.'])
    assert.equal(supportedEmail('test@'+invalid),false);
}
for(const domain of ['example.com','gmail.com','example.ru','yandex.com','b@mail.ru',
  'maіl.ru','bK.ru','mail.ru\n','ya.ru,other@example.com'])
  assert.equal(supportedEmail('test@'+domain),false);
for(const text of ['test..name@' + mailDomains[0],'@ya.ru',null])assert.equal(supportedEmail(text),false);
console.log('Форма проверяет точные домены, регистр, поддомены и похожие символы');
