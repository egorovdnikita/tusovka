// Эти же выражения сборка передаёт PHP. Поддерживаем общий синтаксис JS и PCRE.
const link=String.raw`(?:^|[^\p{L}\p{N}])(?:(?:t|telegram|wa|vk|max)\s*[.．]\s*(?:me|ru|com)|(?:chat\.|api\.)?whatsapp\.com|m\.me|discord\.gg|viber\.com)(?![\p{L}\p{N}])`;
const scheme=String.raw`(?:^|[^\p{L}])(?:tel|tg|mailto|viber|whatsapp|sms|skype)\s*:`;
// Не склеиваем все цифры: адрес, дату и время можно указывать вместе.
const digit=String.raw`[\s().–—-]*[0-9]`;
const phone=String.raw`(?:[+＋]${digit}(?:${digit}){6,14}|[0-9](?:${digit}){9,14})`;
const shortPhone=String.raw`(?:телефон|тел[.]?|звони(?:ть|те)?|номер для связи|ватсап|вотсап|телеграм|тг)\s*[:+–—-]?\s*(?:${digit}){5,}`;
const unit=String.raw`(?:кв(?:артира|артире|артиру)?|комн(?:ата|ате|ату)?|каб(?:инет[ае]?)?|ауд(?:итори[яию])?|под[ъь]?езд[ае]?|эт(?:аж[ае]?)?|домофон[а]?|код\s*(?:двери|под[ъь]?езда|домофона))`;
const numberFirst=String.raw`[0-9]{1,4}\s*[-–—]?\s*(?:й|м|ый|ом|ой|го)?\s*(?:этаж[ае]?|под[ъь]?езд[ае]?|кабинет[ае]?|комнат[аеу]|квартир[аеу]|аудитори[яию])(?!\p{L})`;
// Включать только после запуска способа связи для обычных организаторов.
export const contactFilterEnabled=false;
export const contactPattern=['[@＠]',link,scheme,phone,shortPhone].join('|');
export const publicPatterns={
  ...(contactFilterEnabled?{contact:contactPattern}:{}),
  details:String.raw`(?:^|[^\p{L}])(?:${unit}[\s.:№#–—-]*[0-9]|${numberFirst})`
};
const rules=Object.entries(publicPatterns).map(([code,source])=>[code,new RegExp(source,'iu')]);
export function publicIssue(text){
  const clean=text.replace(/[\p{Cf}\uFE00-\uFE0F]/gu,'').replace(/[０-９]/gu,c=>String(c.charCodeAt(0)-0xff10));
  for(const [code,re] of rules)if(re.test(clean))return code;
}
