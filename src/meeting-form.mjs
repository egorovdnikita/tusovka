import {publicIssue} from './public-fields.mjs';
import {boardLastDate} from './validation.mjs';
import {detectTheme,themes} from './meetings.mjs';

export function selectedTheme(title,theme){
  return typeof theme==='string'&&Object.hasOwn(themes,theme)?theme:detectTheme(title,'');
}

export function meetingIssue({title,place,date,time},stage,now=Date.now()){
  if(!title.trim())return 'title';
  const titleIssue=publicIssue(title);
  if(titleIssue)return titleIssue;
  if(stage==='title')return;
  if(!place.trim())return 'place';
  const placeIssue=publicIssue(place);
  if(placeIssue)return placeIssue;
  if(stage==='place')return;
  if(title.length>90||place.length>120)return 'fields';
  const local=new Date(now+9*3600000).toISOString().slice(0,16);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>boardLastDate(now))return 'date';
  const parsed=Date.parse(date+'T00:00:00Z');
  if(!Number.isFinite(parsed)||new Date(parsed).toISOString().slice(0,10)!==date)return 'date';
  if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)||date+'T'+time<=local)return 'time';
}

const warnings={
  contact:['✏️','Убери контакты из названия и адреса'],
  details:['📍','Подъезд, этаж и номер помещения укажи в отдельных полях адреса'],
  title:['✏️','Укажи название встречи'],
  place:['📍','Укажи место встречи'],
  date:['📅','Выбери дату в пределах 90 дней'],
  time:['🕒','Выбери время в будущем'],
  fields:['📝','Проверь данные встречи'],
  profile:['🔒','Войди заново'],
  account:['👤','Профиль изменился'],
  limit:['⏳','Достигнут лимит публикаций'],
  slowDown:['⏱️','Повтори через минуту'],
  image:['📷','Выбери фото заново'],
  conflict:['📝','Опубликована другая версия'],
  failure:['⚠️','Не удалось опубликовать']
};

export function creationWarning(reason){
  const [emoji,message]=warnings[Object.hasOwn(warnings,reason)?reason:'failure'];
  return {emoji,message};
}
