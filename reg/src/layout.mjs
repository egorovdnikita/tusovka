// Координаты в CSS-пикселях. У карточки или пустого экрана может не быть панели действий.
export function noticePosition(area,actions,viewport,height){
  const edge=(viewport?.height||height)+(viewport?.offsetTop||0);
  const top=actions?.top;
  const anchor=top>area.top&&top<=edge?top:Math.min(edge,area.bottom);
  return {center:area.left+area.width/2,bottom:Math.max(0,height-anchor),width:area.width};
}
export function menuIndex(key,index,count){
  if(!count)return;
  if(key==='Home')return 0;
  if(key==='End')return count-1;
  if(key==='ArrowUp'||key==='ArrowDown')return (index+(key==='ArrowUp'?-1:1)+count)%count;
}
export function scrollEdges(start,end){
  return {before:start>1,after:end-start>1};
}

// Один значок встречается с разным смыслом. Ссылка бывает скопированной
// и недоступной, метка места — подсказкой в форме и результатом копирования.
export function noticeTone(message,icon){
  if(/до перезагрузки|Условия изменились|Фото не сохранилось|Профиль сохранён|Фото сохранено|Опубликована другая версия/.test(message))return 'warning';
  if(icon==='🏁'||message==='Проверяем вход…')return 'info';
  if(['✅','👀','🙈','👋'].includes(icon)||/скопирован/i.test(message))return 'success';
  return 'alert';
}
