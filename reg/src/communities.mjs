// Единый справочник для списка, заголовка и публикации.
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
export const districts=communities.filter(c=>c.section==='Районы');
export const schools=communities.filter(c=>c.section==='Вузы'||c.section==='Колледжи');
export const findCommunity=id=>communities.find(c=>c.id===id)||communities[0];
export function inCommunity(item,id) {
  return id==='all'||item.community===id||item.district===id;
}
export function loadCommunity(){
  try{return findCommunity(localStorage.getItem('tusovki-community')||'all');}catch{return findCommunity('all');}
}

export const cityExamples=[];
