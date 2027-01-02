// Постоянное меню остаётся доступным только на страницах разделов.
export function desktopSection(hash,{mobile,personal,editing,joining,onboarding}){
  if(mobile||joining||onboarding)return '';
  if(hash==='#mine'&&personal)return hash;
  if(hash==='#create'&&editing)return hash;
  return '';
}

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
// Стрелки перемещают фокус внутри видимого ряда. Выбор остаётся за Enter или пробелом.
export function choiceIndex(key,current,count){
  if(current<0||!count)return;
  if(key==='Home')return 0;
  if(key==='End')return count-1;
  if(key==='ArrowLeft')return Math.max(0,current-1);
  if(key==='ArrowRight')return Math.min(count-1,current+1);
}
export function choiceOffset(chip,frame,padding){
  if(chip.left<frame.left+padding)return chip.left-frame.left-padding;
  return Math.max(0,chip.right-frame.right+padding);
}
export function scrollEdges(start,end){
  return {before:start>1,after:end-start>1};
}

// Клавиатура может уменьшить видимую область, окно целиком или оба сразу.
// При масштабировании положение страницы остаётся под управлением браузера.
export function viewportBox(view,innerHeight,restHeight){
  if(!view||Math.abs(view.scale-1)>.01||!view.height)return null;
  const top=Math.max(0,Math.round(view.offsetTop));
  const height=Math.round(view.height);
  return {top,height,bottom:Math.max(0,innerHeight-height-top),
    keyboard:Math.max(restHeight,innerHeight)-height>80};
}

// Один значок встречается с разным смыслом. Ссылка бывает скопированной
// и недоступной, метка места — подсказкой в форме и результатом копирования.
export function noticeTone(message,icon){
  if(/до перезагрузки|Условия изменились|Фото не сохранилось|Профиль сохранён|Фото сохранено|Опубликована другая версия/.test(message))return 'warning';
  if(icon==='🏁'||message==='Проверяем вход…')return 'info';
  if(['✅','👀','🙈','👋'].includes(icon)||/скопирован/i.test(message))return 'success';
  return 'alert';
}
