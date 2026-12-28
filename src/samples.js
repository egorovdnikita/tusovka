import {localISO,minute} from '../src/experience.mjs';

// Примеры не выдаются за записи API. Их идентификаторы не пересекаются с UUID.
// Первые шесть сюжетов взяты из ленты макета, ещё три заполняют остальные категории.
// Адреса зданий проверены, места внутри, имена и время условны.
const addresses={
  'Общага 6Б':'Общежитие №6Б СВФУ, ул. Каландаришвили, 17, блок Б',
  'ГУК':'Главный учебный корпус СВФУ, ул. Кулаковского, 42',
  'Общага №20':'Общежитие №20 СВФУ, ул. Ойунского, 27/2',
  'Нацбиблиотека':'Национальная библиотека, просп. Ленина, 40',
  'ЦСИ':'Центр студенческих инициатив СВФУ, ул. Кулаковского, 42',
  'Площадь Ленина':'Площадь Ленина, просп. Ленина'
};
const scenes=[
  ['stories','Маша','coffee','Страшилки в 502‑м кабинете :) и кто-нибудь принесите пж колу без сахара','Общага 6Б','5 этаж, кабинет 502',4,'😊',true,'21:30'],
  ['walk','Олег','sport','До Сайсары и обратно','ГУК','У главного входа',2,'🤡',false,-20],
  ['coffee','Алена Н.','coffee','за кофе кто?','ГУК','У главного входа',0,'🤖',true,21],
  ['guitar','Леха Терминатор','music','У кого есть гитара? Хочу попробовать сыграть вместе','Общага 6Б','Холл',15,'🐙',false,41],
  ['fish','Анастасия','coffee','Мне из дома передали целый пакет карасей. Кто умеет их чистить?','Общага №20','Кухня на втором этаже',8,'💦',false,56],
  ['uno','Миша','games','Уно на кухне, 4 этаж','Общага №20','4 этаж',12,'🏀',true,'19:40'],
  ['exam','Вика','study','Готовимся к зачёту по математике','Нацбиблиотека','Читальный зал',3,'📚',false,112],
  ['film','Саша','anime','Смотрим аниме и заказываем пиццу','ЦСИ','4 этаж, у аудитории 414',5,'🍕',false,136],
  ['photo','Ира','photo','Прогулка с плёночными камерами','Площадь Ленина','У памятника Ленину',2,'📷',false,160]
];
export function samples(now){
  const local=localISO(now);
  return scenes.map(([key,host,theme,title,shortPlace,where,baseCount,emoji,badge,slot])=>{
    const start=typeof slot==='number'?localISO(now+slot*minute):
      localISO(now+(slot<=local.slice(11,16)?1440:0)*minute).slice(0,10)+'T'+slot;
    return {id:'demo-'+key,sample:true,scene:key,host,theme,title,shortPlace,place:'Якутск, '+addresses[shortPlace]+' · '+where,
      baseCount,emoji,badge,date:start.slice(0,10),time:start.slice(11,16),listed:true,community:'svfu',
      description:'',group:'',district:['exam','photo'].includes(key)?'center':['fish','uno'].includes(key)?'october':undefined};
  });
}
export function presentExamples(records,show,items){
  return show?[...records,...items]:records;
}
