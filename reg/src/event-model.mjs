import {normalizePoint} from './point.js';
import {visibleInFeed} from './promotion.mjs';

// 2ГИС принимает долготу перед широтой. В поиск попадает только публичное место.
export function meetingMapLink({point,place,listed,hidden,snapshot}){
  if(!listed||hidden||snapshot)return null;
  const pin=normalizePoint(point);
  if(pin)return 'https://2gis.ru/geo/'+pin.lng+','+pin.lat;
  const address=typeof place==='string'?place.trim():'';
  if(!address||address==='Адрес скрыт')return null;
  const query=/^(?:г\.?\s*)?якутск(?:[\s,]|$)/iu.test(address)?address:'Якутск, '+address;
  return 'https://2gis.ru/search/'+encodeURIComponent(query);
}

// Не копируем query, хеш формы или состояние профиля в ссылку.
export function meetingLink(item,origin){
  if(!item?.listed||item.snapshot||item.hidden||!/^[a-f0-9]{32}$/.test(item.id))throw Error('Встреча недоступна.');
  const page=new URL(origin);
  if(!['https:','http:'].includes(page.protocol))throw Error('Не удалось создать ссылку.');
  return new URL('/#meeting-'+item.id,page.origin).href;
}

// При пролистывании состав списка может измениться. Повторная страница
// обновляет публичные данные, не дублирует строку и не добавляет фиктивных людей.
export function mergeMembers(existing,page,photos=false){
  const people=new Map(existing.map(person=>[person.publicId,person]));
  for(const {publicId,name,emoji,avatarColor,statusEmoji,school,mine,blockId,blocked,portrait,telegramVerified} of page){
    const person={publicId,name,emoji,mine:mine===true};
    if(photos&&school)person.school=school;
    if(photos&&portrait)person.portrait=portrait;
    if(avatarColor)person.avatarColor=avatarColor;
    if(statusEmoji)person.statusEmoji=statusEmoji;
    if(telegramVerified===true)person.telegramVerified=true;
    if(!person.mine&&typeof blockId==='string'&&/^[1-9]\d{0,17}\.[a-f0-9]{64}$/.test(blockId)&&typeof blocked==='boolean'){
      person.blockId=blockId;
      person.blocked=blocked;
    }
    people.set(publicId,person);
  }
  return [...people.values()].sort((a,b)=>Number(b.mine)-Number(a.mine));
}

// Отказ не зависит от доступности контакта организатора.
export function canLeaveMeeting(user,item,now){
  return !!user?.id&&item.listed===true&&item.liked===true&&!item.mine&&!item.hidden&&visibleInFeed(item,now);
}

// При изменении состава начинаем с первой страницы. Вторая страница может
// быть неполной, поэтому общее число участников берём только из ответа.
export function participantPage(previous,{interest,anonymous,participants,next,liked,participantPhotos}){
  const photos=participantPhotos===true;
  if(!Number.isSafeInteger(interest)||interest<0||!Array.isArray(participants))throw Error('Не удалось загрузить участников');
  if(previous&&(interest!==previous.interest||anonymous!==previous.anonymous||liked!==previous.liked||photos!==previous.photos))return null;
  return {interest,anonymous,next,liked,photos,members:mergeMembers(previous?.members||[],participants,photos)};
}

export function participantTitle(page,error){
  return page&&!error?'Участники · '+page.interest:'Участники';
}

export function stopState(error){
  return [401,403,409].includes(error.status)?'session':error.status===404?'missing':'offline';
}

// Отсутствие записи само по себе не доказывает, что человек отказался.
export function participantAccess(item,user,past,left){
  if(!item.listed||item.hidden)return null;
  if(past)return 'ended';
  if(!user?.id)return 'guest';
  if(item.reported)return 'reported';
  if(item.mine||(item.liked&&item.participating===true&&item.author?.publicId))return 'inside';
  if(item.liked&&item.participating===true)return 'restricted';
  return left?'left':'available';
}
