import {communities} from './communities.mjs';
import {detectTheme, examples, groupLink, validPoint} from './meetings.mjs';
import {startsAt} from './promotion.mjs';

export const reasons=['Спам или реклама','Подозрительная ссылка или обман','Чужие личные данные','Угрозы или травля','Встреча отменена','Другое'];
// Последний допустимый календарный день общей афиши по Якутску.
export const boardLastDate=now=>new Date(now+90*86400000+9*3600000).toISOString().slice(0,10);
export const maxImage=1024*1024;
export const maxBody=1450000;
export class Invalid extends Error {}
const fields=['title','date','time','place','group','description','host','listed','point','community','image','coverId'];

export function validate(input,now=Date.now()) {
  if(!input || typeof input!=='object' || Array.isArray(input) || Object.keys(input).some(k=>!fields.includes(k)))
    throw new Invalid('Проверьте поля встречи.');
  function text(key,limit,label,required=false) {
    const raw=input[key]===undefined?'':input[key];
    if(typeof raw!=='string'|| raw.length>limit || /[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(raw)
      || (key!=='description' && /[\n\t]/.test(raw)) || (required && !raw.replace(/[\s\p{Cf}]/gu,'')))
      throw new Invalid('Проверьте поле «'+label+'». До '+limit+' знаков.');
    return raw.trim();
  }
  const title=text('title',90,'Название',true), place=text('place',120,'Место',true);
  const description=text('description',1200,'Описание'), host=text('host',50,'Организатор');
  const date=text('date',10,'Дата',true), time=text('time',5,'Время',true);
  const start=startsAt({date,time});
  if(!/^\d{4}-\d\d-\d\d$/.test(date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)||
     !Number.isFinite(start)||new Date(start+9*3600000).toISOString().slice(0,10)!==date||start<=now)
    throw new Invalid('Выберите существующую дату и будущее время по Якутску.');
  const group=groupLink(text('group',350,'Группа'));
  if(group===null)throw new Invalid('Укажите ссылку на группу Telegram или WhatsApp.');
  const {community,listed,point=null,coverId,image=''}=input;
  if(!communities.some(c=>c.id===community)||typeof listed!=='boolean')throw new Invalid('Проверьте ленту и видимость.');
  if(point!==null && !validPoint(point))throw new Invalid('Укажите точку на карте заново.');
  if(coverId!==undefined && (!examples.some(i=>i.id===coverId)||image))throw new Invalid('Замените обложку.');
  if(typeof image!=='string'||image.length>4*Math.ceil(maxImage/3)+23||
     (image && !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(image)))
    throw new Invalid('Нужно фото JPEG до 1 МБ после сжатия.');
  return {title,date,time,place,group,description,host,listed,point,community,coverId,image,theme:detectTheme(title,description)};
}
