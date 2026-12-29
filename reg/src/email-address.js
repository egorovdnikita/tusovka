// Из этого же списка сборка формирует константу PHP. Только точные домены.
export const mailDomains=[
  'mail.ru','bk.ru','inbox.ru','list.ru','internet.ru',
  'yandex.ru','ya.ru','rambler.ru','ro.ru'
];
export const providerHint='Подойдёт почта Mail, Яндекса или Рамблера.';
export const providerError='Этот домен не поддерживается. Доступны '+mailDomains.join(', ')+'.';
export function supportedEmail(email){
  const normalized=normalizeEmail(email);
  return !!normalized&&mailDomains.includes(normalized.split('@')[1]);
}

// Столько же символов и те же допустимые адреса, что в Accounts::address.
export function normalizeEmail(input){
  if(typeof input!=='string'||/[^\x20-\x7e]/.test(input))return '';
  const email=input.replace(/^ +| +$/g,'').toLowerCase();
  if(email.length>254||email.includes('..')||email.includes('.@')||
    !/^[a-z0-9][a-z0-9._+%-]{0,63}@[a-z0-9.-]+\.[a-z]{2,63}$/.test(email))return '';
  const labels=email.split('@')[1].split('.');
  return labels.every(part=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))?email:'';
}
