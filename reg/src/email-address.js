// Столько же символов и те же допустимые адреса, что в Accounts::address.
export function normalizeEmail(input){
  if(typeof input!=='string'||/[^\x20-\x7e]/.test(input))return '';
  const email=input.replace(/^ +| +$/g,'').toLowerCase();
  if(email.length>254||email.includes('..')||email.includes('.@')||
    !/^[a-z0-9][a-z0-9._+%-]{0,63}@[a-z0-9.-]+\.[a-z]{2,63}$/.test(email))return '';
  const labels=email.split('@')[1].split('.');
  return labels.every(part=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))?email:'';
}

// Только для отображения. В запросы по-прежнему уходит исходный адрес.
export function maskEmail(input){
  if(typeof input==='string'&&/^[a-z0-9]?•{3,}[a-z0-9._+%-]?@[a-z0-9.-]+$/i.test(input))return input;
  const email=normalizeEmail(input);
  if(!email)return '';
  const [local,domain]=email.split('@');
  return local[0]+'•••'+(local.length>2?local.at(-1):'')+'@'+domain;
}

// По этому же списку сборка ограничивает серверную отправку кодов.
export const mailDomains=[
  'mail.ru','bk.ru','inbox.ru','list.ru','internet.ru',
  'yandex.ru','ya.ru','rambler.ru','ro.ru'
];
export function supportedEmail(input){
  const email=normalizeEmail(input);
  return !!email&&mailDomains.includes(email.split('@')[1]);
}

export function logoutNotice(ownerEmail){
  return ownerEmail&&!supportedEmail(ownerEmail)
    ?'На эту почту код больше не придёт. После выхода снова войти не получится.'
    :'Для повторного входа понадобится код из письма.';
}

export function codeDigits(value){
  return value.replace(/[^0-9]/g,'').slice(0,6);
}
export function remainingTime(seconds){
  return [Math.floor(seconds/60),seconds%60].map(value=>String(value).padStart(2,'0')).join(':');
}

// Первое «Знакомство» уже связано с подтверждённой почтой через pendingId.
export function profileNeedsCode(original,name,emoji,school=original?.school,appearanceEdit=false){
  return !!original&&(original.name!==name.trim().replace(/\s+/gu,' ')||original.emoji!==emoji||
    (original.school||'')!==(school||'')||appearanceEdit);
}

// Код входа нельзя повторно использовать для редактирования, и наоборот.
export function pendingChallenge(recent,data,now=Date.now()){
  if(!recent||recent.email!==data.email||recent.editProfileId!==data.editProfileId||recent.until<=now)return null;
  return {id:recent.id,...(recent.expiresAt?{expiresAt:recent.expiresAt}:{}),retryAfter:Math.ceil((recent.until-now)/1000)};
}

// Один и тот же переход для плюса в шапке, прямой ссылки и черновика.
// Только подтверждённый незавершённый вход открывает создание профиля.
export function profileStep(requested,account,enabled=true){
  if(account.user)return ['account','editCode'].includes(requested)?requested:'view';
  if(!enabled||account.checking||account.error)return 'view';
  if(requested==='code'||requested==='email')return requested;
  if(!account.pendingId||!account.expires)return 'email';
  return requested==='intro'?'intro':'age';
}
