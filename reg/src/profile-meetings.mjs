// Оба раздела строятся из одного ответа list для текущей сессии, до фильтров
// ленты. При обновлении берём последнюю версию каждой карточки, включая отказы.
export function profileMeetings(items){
  const mine=[],going=[];
  for(const item of new Map(items.map(item=>[item.id,item])).values()){
    if(!item.listed||item.hidden||item.snapshot)continue;
    if(item.mine===true)mine.push(item);
    else if(item.mine===false&&item.liked===true&&item.participating===true)going.push(item);
  }
  return {mine,going};
}
