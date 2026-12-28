// Оформление остаётся у карточки после завершения показа в топе.
export const designs = {
  plain:'Нет',aurora:'Север',sunset:'Закат',frost:'Лёд',rhythm:'Сирень'
};
export const hoursCost = {6:49,24:99};
export const standard = {design:'plain',hours:0};
const hour = 3600000;
export const startsAt = item=>Date.parse(item.date+'T'+item.time+':00+09:00');
// Срок показа в ленте не меняет длительность встречи и срок доступа владельца.
const meetingDuration=2*hour,feedWindow=30*60000;
export const endsAt=item=>startsAt(item)+meetingDuration;
export const visibleInFeed=(item,now)=>item.listed&&now<startsAt(item)+feedWindow;
// В старых и новых записях индекс ends хранит начало + длительность.
// Для запроса ends > ? сдвигаем границу, не переписывая записи.
export const feedEndThreshold=now=>now+meetingDuration-feedWindow;

export function activeUntil(item,now) {
  const end = Math.min(item.promotedUntil,startsAt(item));
  return item.listed && end>now ? end : 0;
}
export function offers(item,now) {
  if (!item.listed || activeUntil(item,now)) return [];
  const left=startsAt(item)-now;
  if (!(left>0)) return [];
  return left>6*hour ? [6,24] : [6];
}
// Общие правила редактора, предпросмотра и сервера. Черновик не содержит сроков.
export function freePlan(item,choice,now,previous){
  const periods=offers(item,now);
  const current=previous&&activeUntil(previous,now);
  if(current&&previous.promotedHours===24&&periods.length===1)periods.push(24);
  const same=choice.hours>0&&previous?.promotedHours===choice.hours;
  const expired=same&&!current&&!choice.renew;
  const hours=!expired&&periods.includes(choice.hours)?choice.hours:0;
  const at=hours?(same&&current?previous.promotedAt:now):0;
  const until=hours?Math.min(startsAt(item),same&&current?current:at+hours*hour):0;
  return {periods,hours,at,until,expired};
}

export function quote(item,choice,now) {
  const design=Object.hasOwn(designs,choice.design)?choice.design:'plain';
  const hours=offers(item,now).includes(choice.hours)?choice.hours:0;
  const until=activeUntil(item,now);
  const price=hoursCost[hours] || (design==='plain'||item.hasDesign||until ? 0 : 29);
  return {design,hours,price,until:hours ? Math.min(startsAt(item),now+hours*hour) : until};
}
export function applyChoice(item,choice,now) {
  const {design,until,price}=quote(item,choice,now);
  return {...item,design,promotedUntil:until,promotedAt:until ? activeUntil(item,now)?item.promotedAt:now : 0,
    hasDesign:Boolean(item.hasDesign||price)};
}
// Сначала отбираем встречи по категории. Затем распределяем
// закрепления по ленте, сохраняя обычный порядок остальных карточек.
export function rankFeed(matches,now) {
  const pinned=[],normal=[];
  for(const item of matches) (activeUntil(item,now)?pinned:normal).push(item);
  pinned.sort((a,b)=>Number(!!a.sample)-Number(!!b.sample) || b.promotedAt-a.promotedAt);
  const result=[];
  let p=0,n=0;
  while(p<pinned.length || n<normal.length) {
    if(p<pinned.length) result.push(pinned[p++]);
    for(let i=0;i<5 && n<normal.length;i++) result.push(normal[n++]);
  }
  return result;
}
