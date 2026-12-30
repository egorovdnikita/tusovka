import assert from 'node:assert/strict';
import examples from './public-fields.json' with {type:'json'};
import {meetingIssue,creationWarning} from '../../src/meeting-form.mjs';
import {publicIssue,contactPattern,contactFilterEnabled} from '../../src/public-fields.mjs';
for(const [kind,values] of Object.entries(examples)){
  const expected=kind==='ok'||(kind==='contact'&&!contactFilterEnabled)?undefined:kind;
  for(const text of values){
    if(kind==='contact')assert.match(text.normalize('NFKC').replace(/\p{Cf}/gu,''),new RegExp(contactPattern,'iu'));
    assert.equal(publicIssue(text),expected,text);
    assert.equal(meetingIssue({title:text},'title'),expected,text);
    assert.equal(meetingIssue({title:'Встреча',place:text},'place'),expected,text);
    if(expected)assert.notEqual(creationWarning(expected).message,creationWarning('failure').message);
  }
}
console.log('Открытые поля встречи проверены на клиенте');
