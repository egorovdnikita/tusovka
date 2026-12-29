import {schools} from './schools.mjs';

const additional=[
  ['yivt','ул. Водников, 1/1'],['yivt','ул. Водников, 1/3'],
  ['aguikki','ул. Орджоникидзе, 28'],['aguikki','ул. Кирова, 33'],
  ['yaepi','ул. Стадухина, 78'],['yaepi','просп. Ленина, 60']
];
function building(school,address=school.address,id=school.id){
  return {id,name:school.name,address,community:school.id,aliases:[school.about,...school.aliases]};
}
export const places=[
  {id:'svfu-guk',name:'Главный учебный корпус СВФУ',address:'ул. Кулаковского, 42',community:'svfu',
    aliases:['ГУК','ГУК СВФУ','ЯГУ','Северо-Восточный федеральный университет','Аммосова']},
  {id:'svfu-mi',name:'Медицинский институт СВФУ',address:'ул. Кулаковского, 36',community:'svfu',
    aliases:['МИ СВФУ','Мединститут','Медицинский институт']},
  ...schools.map(school=>building(school)),
  ...additional.map(([id,address],i)=>building(schools.find(s=>s.id===id),address,id+'-'+i)),
  {id:'svfu-csi',name:'Центр студенческих инициатив СВФУ',address:'ул. Кулаковского, 42',community:'svfu',
    aliases:['ЦСИ','ЦСИ СВФУ','ГУК']},
  {id:'svfu-6b',name:'Общежитие №6Б СВФУ',address:'ул. Каландаришвили, 17, блок Б',community:'svfu',
    aliases:['Общага 6Б','Общага №6Б','Общага 6 Б','Общежитие 6Б','6б','6b']},
  {id:'svfu-20',name:'Общежитие №20 СВФУ',address:'ул. Ойунского, 27/2',community:'svfu',
    aliases:['Общага 20','Общага №20','Общежитие 20','Общежитие №4 (20)']},
  {id:'national-library',name:'Национальная библиотека Якутии',address:'просп. Ленина, 40',community:null,
    aliases:['Нацбиблиотека','Нацбиб','Национальная библиотека Республики Саха','НБ РС(Я)']},
  {id:'lenin-square',name:'Площадь Ленина',address:'просп. Ленина, у памятника Ленину',community:null,
    aliases:['Памятник Ленину','Площадь В. И. Ленина']},
  {id:'park',name:'Центральный парк культуры и отдыха',address:'ул. Лермонтова, 64/2',community:null,
    aliases:['ЦПКиО','Городской парк','Парк культуры']},
  {id:'triumph',name:'Спорткомплекс «Триумф»',address:'ул. Ойунского, 26',community:null,
    aliases:['СК Триумф','ЦСП Триумф','УСК Триумф','Центр спортивной подготовки']},
  {id:'yakut-museum',name:'Якутский музей им. Ем. Ярославского',address:'просп. Ленина, 5/2',community:null,
    aliases:['Краеведческий музей','Музей истории и культуры народов Севера']},
  {id:'sakha-theatre',name:'Саха театр им. П. А. Ойунского',address:'ул. Орджоникидзе, 1',community:null,
    aliases:['Саха академический театр','Саха театр','Сахатеатр']},
  {id:'library-smart',name:'SMART-библиотека',address:'ул. Ларионова, 12А',community:null,
    aliases:['Смарт-библиотека','Смарт библиотека','203 микрорайон','Библиотека №22']},
  {id:'library-3d',name:'Библиотека «Три-Д»',address:'ул. Хабарова, 27/1',community:null,
    aliases:['Три Д','3D','3Д','Библиотека №19']},
  {id:'library-mayak',name:'Библиотека «Маяк»',address:'ул. Маяковского, 81',community:null,
    aliases:['Школьный мир','Библиотека №2']},
  {id:'library-home',name:'Библиотека «Тёплый дом»',address:'ул. 50 лет Советской Армии, 23',community:null,
    aliases:['Теплый дом','Библиотека №6']},
  {id:'airport',name:'Аэропорт Якутск',address:'пл. Валерия Кузьмина, 10',community:null,
    aliases:['Аэропорт имени Платона Ойунского','Привокзальная площадь аэропорта','Аэровокзал','YKS']}
];
