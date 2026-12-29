// Контакты формы не попадают в черновик встречи или публичную модель автора.
export function whatsappNumber(text){
  let number=text.trim().replace(/[\s()\-‐‑–]/gu,'');
  if(/^89\d{9}$/.test(number))number='+7'+number.slice(1);
  if(/^9\d{9}$/.test(number))number='+7'+number;
  if(/^79\d{9}$/.test(number))number='+'+number;
  return /^\+[1-9]\d{7,14}$/.test(number)?number:'';
}

export function telegramName(text){
  const name=text.trim().replace(/^@/,'');
  return /^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(name)?name:'';
}

export function contactLabel(kind,value){
  if(!value)return '';
  return kind==='telegram'?'@'+value:value.replace(/^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/,'+7 $1 $2-$3-$4');
}

// Копируем номер с кодом страны и имя с одним @. Ссылки и лишние поля ответа игнорируем.
export function organizerContacts({whatsapp,telegram}){
  const entries=[];
  if(typeof whatsapp==='string'&&whatsapp&&whatsappNumber(whatsapp)===whatsapp)
    entries.push({kind:'whatsapp',title:'WhatsApp',label:contactLabel('whatsapp',whatsapp),value:whatsapp});
  if(typeof telegram==='string'&&telegram&&telegramName(telegram)===telegram)
    entries.push({kind:'telegram',title:'Telegram',label:'@'+telegram,value:'@'+telegram});
  return entries;
}

export async function copyContact(value,until,env=globalThis){
  if(env.document.hidden||!(Date.now()<until))return 'closed';
  try{
    await env.navigator.clipboard.writeText(value);
    return 'copied';
  }catch{
    return 'manual';
  }
}

export function contactForm(saved={},draft={},meeting=false){
  const whatsapp=saved.whatsapp||'',telegram=saved.telegram||'';
  const phoneText=meeting&&whatsapp?whatsapp:draft.whatsapp??whatsapp;
  const nameText=meeting&&telegram?telegram:draft.telegram??telegram;
  const useWhatsapp=meeting?draft.shareWhatsapp:!!phoneText.trim();
  const useTelegram=meeting?draft.shareTelegram:!!nameText.trim();
  const contactWhatsapp=useWhatsapp?whatsappNumber(phoneText):'';
  const contactTelegram=useTelegram?telegramName(nameText):'';
  const invalid={whatsapp:!!useWhatsapp&&!contactWhatsapp,telegram:!!useTelegram&&!contactTelegram};
  const changed=meeting?!!(useWhatsapp||useTelegram):contactWhatsapp!==whatsapp||contactTelegram!==telegram;
  const consent=changed&&!!(useWhatsapp||useTelegram);
  const ready=!invalid.whatsapp&&!invalid.telegram&&(!consent||draft.confirmed===true);
  const payload=changed&&ready?{contactWhatsapp,contactTelegram,contactRevision:saved.revision??null}:undefined;
  if(payload&&meeting){
    payload.saveWhatsapp=!!(contactWhatsapp&&!whatsapp&&draft.saveWhatsapp);
    payload.saveTelegram=!!(contactTelegram&&!telegram&&draft.saveTelegram);
  }else if(payload&&consent)payload.contactConsent='__CONTACTS_VERSION__';
  return {changed,consent,ready,invalid,payload};
}
