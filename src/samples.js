import {localISO,minute} from '../src/experience.mjs';

// Примеры не выдаются за записи API. Их идентификаторы не пересекаются с UUID.
const scenes=[
  ['stories','Маша','coffee','Страшилки в 502‑м кабинете :) и кто-нибудь принесите пж колу без сахара','Общага 6Б','5 этаж, кабинет 502',4,'😊',true,'21:30'],
  ['walk','Олег','sport','До Сайсары и обратно','ГУК','У главного входа',2,'🤡',false,-20],
  ['coffee','Алена Н.','coffee','за кофе кто?','ГУК','У кофейни',0,'🤖',true,21],
  ['guitar','Леха Терминатор','music','У кого есть гитара? Хочу попробовать сыграть вместе','Общага 6Б','Холл',15,'🐙',false,41],
  ['fish','Анастасия','coffee','Мне из дома передали целый пакет карасей. Кто умеет их чистить?','Общага №20','Кухня на втором этаже',8,'💦',false,56],
  ['uno','Миша','games','Уно на кухне, 4 этаж','Общага №20','4 этаж',12,'🏀',true,'19:40'],
  ['exam','Вика','study','Готовимся к зачёту по математике','Нацбиблиотека','Читальный зал',3,'📚',false,112],
  ['film','Саша','anime','Смотрим аниме и заказываем пиццу','ЦСИ','У входа',5,'🍕',false,136],
  ['photo','Ира','photo','Прогулка с плёночными камерами','Площадь Ленина','У фонтана',2,'📷',false,160]
];
export function samples(now){
  const local=localISO(now);
  return scenes.map(([key,host,theme,title,shortPlace,where,baseCount,emoji,badge,slot],index)=>{
    const start=typeof slot==='number'?localISO(now+slot*minute):
      localISO(now+(slot<=local.slice(11,16)?1440:0)*minute).slice(0,10)+'T'+slot;
    return {id:'demo-'+key,sample:true,scene:key,host,theme,title,shortPlace,place:shortPlace+', '+where,
      baseCount,emoji,badge,date:start.slice(0,10),time:start.slice(11,16),listed:true,community:'agatu',
      description:'',group:'',district:index===6?'center':'saysar'};
  });
}
export function presentExamples(records,show,items){
  return show?[...records,...items]:records;
}
