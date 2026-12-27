import {venues} from './meetings.mjs';

// В демо округ выбирается как лента. Границы по координатам не определяются.
export const communities=[
  {id:'all',name:'Весь Якутск',icon:'city'},
  {id:'svfu',section:'Вузы',name:'СВФУ',about:'Северо-Восточный федеральный университет'},
  {id:'agatu',section:'Вузы',name:'АГАТУ',about:'Арктический государственный агротехнологический университет'},
  {id:'aguikki',section:'Вузы',name:'АГУИККИ',about:'Арктический государственный университет искусств, культуры и креативных индустрий'},
  {id:'ypk',section:'Колледжи',name:'ЯПК',about:'Якутский педагогический колледж им. С. Ф. Гоголева'},
  {id:'ymk',section:'Колледжи',name:'ЯМК',about:'Якутский медицинский колледж'},
  ...[
    ['auto','Автодорожный','bus'],['gagarin','Гагаринский','plane'],['gubin','Губинский','buildings-3'],
    ['october','Октябрьский','streets'],['industry','Промышленный','buildings-2'],
    ['saysar','Сайсарский','square-academic-cap'],['stroitel','Строительный','buildings'],['center','Центральный','compass']
  ].map(([id,name,icon])=>({id,name,icon,section:'Районы'}))
];
export const findCommunity=id=>communities.find(c=>c.id===id)||communities[1];
export function inCommunity(item,id) {
  return id==='all'||(item.community||'svfu')===id||item.district===id;
}
export function loadCommunity(){
  try{return findCommunity(localStorage.getItem('tusovki-community'));}catch{return findCommunity('svfu');}
}

const spots={
  ...venues,
  agro:['Остановка «ЯГСХА»',[129.6857,62.0079]],
  plaza:['Площадь Орджоникидзе',[129.7351,62.0343]],
  lake:['Озеро Талое',[129.7355,62.0429]],
  park:['Городской парк',[129.7061,62.0467]],
  air:['Сквер у аэропорта',[129.7671,62.0854]],
  port:['Речной порт',[129.7679,62.0417]],
  sport:['Стадион «Туймаада»',[129.7176,62.0359]]
};
// Координаты прототипа, без запросов к геокодеру.
export const localPlaces=Object.values(spots).map(([name,point])=>({name,point}));
export const cityExamples=[];
