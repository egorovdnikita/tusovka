import {places} from './places.mjs';

export const formatPlace=point=>point.name+', '+point.address;

// Не геокодируем произвольный ввод. Улица и номер дома должны совпасть целиком.
function normalize(text){
  return text.toLowerCase().replaceAll('ё','е').replace(/[^а-яa-z0-9өһҕүң]+/gu,' ')
    .trim().replace(/^(?:г )?якутск(?: |$)/u,'')
    .replace(/(^| )(?:улица|ул|проспект|просп|пр т|площадь|пл|дом|д)(?= [а-я0-9])/gu,'$1')
    .replace(/ +/g,' ').trim();
}
const catalog=places.map(point=>{
  const terms=[point.name,point.address,...point.aliases].map(normalize);
  return {point,terms,label:normalize(formatPlace(point)),address:normalize(point.address),
    words:terms.join(' ').split(' ')};
});

function streetType(raw){
  const prefix=raw.toLowerCase().trim().replace(/^(?:г\.?\s*)?якутск[, ]+/u,'').split(/[ .,]/)[0];
  if(['улица','ул'].includes(prefix))return 'улица';
  if(['пр-т','проспект','просп','пр'].includes(prefix))return 'проспект';
  if(['пл','площадь'].includes(prefix))return 'площадь';
  return '';
}
export function matchPlace(raw){
  const value=normalize(raw),type=streetType(raw);
  const matches=value?catalog.filter(p=>p.label===value||(p.address===value&&(!type||type===streetType(p.point.address)))):[];
  return matches.length===1?matches[0].point:undefined;
}

// Лента влияет только на порядок подсказок. Выбор места не меняет ленту.
export function suggestPlaces(raw,feed='all'){
  const query=normalize(raw),words=query.split(' ');
  if(!query&&raw.trim()&&!/^(г\.?\s*)?якутск$/iu.test(raw.trim()))return [];
  const score=p=>Number(p.terms.includes(query)||p.label===query)*4+
    Number(p.terms.some(s=>s.startsWith(query)))*2+
    Number(p.point.community===feed);
  const type=streetType(raw);
  return catalog.filter(p=>(!type||type===streetType(p.point.address)||type===streetType(p.point.name))&&
    (!query||words.every(w=>p.words.some(token=>token.startsWith(w)))))
    .sort((a,b)=>score(b)-score(a)).map(p=>p.point);
}
