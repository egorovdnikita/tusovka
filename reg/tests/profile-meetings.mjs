import assert from 'node:assert/strict';
import {profileMeetings} from '../src/profile-meetings.mjs';
import {inCommunity} from '../src/communities.mjs';
import {maskEmail} from '../src/email-address.js';

const own={id:'own',listed:true,mine:true,community:'svfu',liked:false,participating:false};
const outside={...own,id:'outside',mine:false,community:'agatu'};
const first={...outside,liked:true,participating:true};
const second={...first,id:'second',community:'ymk'};
const third={...first,id:'third',community:'svfu'};
assert.deepEqual(profileMeetings([]),{mine:[],going:[]});
assert.deepEqual(profileMeetings([own,outside]),{mine:[own],going:[]});
assert.equal(inCommunity(first,'svfu'),false);
assert.deepEqual(profileMeetings([first,second]),{mine:[],going:[first,second]});
assert.deepEqual(profileMeetings([own,first,own,first,second]),{mine:[own],going:[first,second]});
// Встреча автора остаётся только в его разделе, даже у старого клиента с собственным откликом.
const reactedOwn={...own,liked:true,participating:true};
assert.deepEqual(profileMeetings([reactedOwn]),{mine:[reactedOwn],going:[]});
for(const flags of [{participating:false},{participating:undefined},{participating:'true'},{liked:false},
  {hidden:true},{snapshot:true},{listed:false},{mine:undefined}]){
  assert.deepEqual(profileMeetings([{...first,...flags}]),{mine:[],going:[]});
}
// Ответ смены содержит изменившуюся встречу и previous. Берём обе новые версии,
// старый отклик не возвращается из-за более раннего дубля в списке.
const replacement={...third,previous:outside};
assert.deepEqual(profileMeetings([own,first,second,replacement.previous,third]),{mine:[own],going:[second,third]});
assert.deepEqual(profileMeetings([first,outside]),{mine:[],going:[]});
assert.deepEqual(profileMeetings([outside,first]),{mine:[],going:[first]});
assert.equal(maskEmail('Anna@example.com'),'a•••a@example.com');
assert.equal(maskEmail('a•••a@example.com'),'a•••a@example.com');
assert.equal(maskEmail('a•••••@example.com'),'a•••••@example.com');
assert.equal(maskEmail('ab@example.com'),'a•••@example.com');
assert.equal(maskEmail('broken'),'');
assert.equal(maskEmail(),'');

console.log('Профиль: разделы, подтверждённые встречи вне ленты, отказ, замена, дубли и маска почты проверены.');
