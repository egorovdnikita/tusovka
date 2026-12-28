// Подсказки из текста заполняют поля, но не подтверждают шаг за пользователя.
export const stages=['title','place','schedule','review'];
export function firstStage(seed){
  if(seed.draftId)return 'review';
  return seed.title?.trim()?'place':'title';
}
export function canAdvance(stage,{title,place,date,time}){
  if(!title.trim())return false;
  if(stage==='title')return true;
  if(!place.trim())return false;
  return stage==='place'||!!(date&&time);
}
