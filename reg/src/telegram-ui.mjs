import {organizerContacts} from './contact-fields.mjs';

// Изменения остаются в форме до сохранения и подтверждения по почте.
export function unlinkTelegram(unlink){
  return {unlink,binding:null,confirmed:false,saveTelegram:false,approval:null};
}

export function shareTelegram(share){
  // Подтверждённое имя остаётся доступным при повторном включении переключателя.
  return {shareTelegram:share,confirmed:false,saveTelegram:false,approval:null};
}

const failures={
  telegramCode:{title:'Код не подошёл',illustration:'📨',hint:'Проверь код в последнем сообщении бота.',action:'Ввести код',resume:true},
  telegramExpired:{title:'Код устарел',illustration:'⏳',hint:'Начни проверку заново здесь и снова открой бота.',action:'Начать заново'},
  telegramMissing:{title:'Нужно имя пользователя',illustration:'👤',hint:'Укажи @username в настройках Telegram.',action:'Повторить'},
  telegramTaken:{title:'Telegram уже занят',illustration:'🔒',hint:'Аккаунт привязан к другому профилю.',action:'Сменить аккаунт'},
  telegramUnavailable:{title:'Бот недоступен',illustration:'📡',hint:'Попробуй подключить Telegram позже.',action:'Повторить'}
};

export function telegramFailure(reason,canResume){
  if(reason==='telegramCode'&&!canResume||reason==='telegramRequired')return failures.telegramExpired;
  if(reason==='telegramUnavailable'&&canResume)return {
    title:'Бот недоступен',illustration:'📡',hint:'Если код уже пришёл, введи его.',action:'Ввести код',resume:true
  };
  return Object.hasOwn(failures,reason)?failures[reason]:null;
}

export function telegramPrompt(link,opened,code,failure){
  if(failure)return failure;
  if(!link)return {title:'Подключить Telegram?',hint:'Бот передаст «Тусовке» твой ID и имя в Telegram. Данные могут обрабатываться за рубежом.'};
  const hint=!opened?'Нажми «Старт» в боте и вернись с кодом.':
    code.length===6?'Проверь код из сообщения бота.':'Введи 6 цифр из сообщения бота.';
  return {title:'Код из Telegram',hint};
}

export function nextRequestAt(retryAfter,now=Date.now()){
  const seconds=Number(retryAfter);
  return Number.isFinite(seconds)&&seconds>0?now+seconds*1000:0;
}

export function approvalError({reason,status}){
  if(status===410||reason==='expired')return 'expired';
  return reason==='code'?'incorrect':'other';
}

// Даже если встреча ещё идёт, после 30 секунд для показа имени нужен новый ответ.
export function organizerAccess(data,now=Date.now()){
  const [entry]=organizerContacts(data??{});
  if(!entry||!Number.isFinite(data.expires))return {state:'unavailable'};
  if(data.expires<=now)return {state:'expired'};
  return {state:'ready',entry,until:Math.min(now+30000,data.expires)};
}

export function contactFailure({status,code,message}){
  if(status===403||status===404||code==='contactsChanged')return {state:'unavailable'};
  return {state:'error',message:message||'Не удалось получить контакты.'};
}
