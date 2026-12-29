import {places} from './places.mjs';
import {districts,schools,findCommunity} from './communities.mjs';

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
    words:[...terms,point.district?normalize(findCommunity(point.district).name):''].join(' ').split(' ')};
});

function streetType(raw){
  const prefix=raw.toLowerCase().trim().replace(/^(?:г\.?\s*)?якутск[, ]+/u,'').split(/[ .,]/)[0];
  if(['улица','ул'].includes(prefix))return 'улица';
  if(['пр-т','проспект','просп','пр'].includes(prefix))return 'проспект';
  if(['пл','площадь'].includes(prefix))return 'площадь';
  return '';
}
function matchesFor(raw){
  const value=normalize(raw),type=streetType(raw);
  return value?catalog.filter(p=>p.label===value||(p.address===value&&(!type||type===streetType(p.point.address)))):[];
}

export function matchPlace(raw){
  const matches=matchesFor(raw);
  return matches.length===1?matches[0].point:undefined;
}

// Например, ГУК и ЦСИ находятся в одном доме. Можно предложить общий
// район и вуз, но нельзя подставить название конкретного места.
function shared(raw,key){
  const matches=matchesFor(raw),value=matches[0]?.point[key];
  return matches.every(p=>p.point[key]===value)?value:undefined;
}

export function choicesForPlace(previous,next,choices){
  const before=shared(previous,'address'),after=shared(next,'address');
  return before===after?choices:{};
}

export function suggestPlaces(raw,feed='all'){
  const query=normalize(raw),words=query.split(' ');
  if(!query&&raw.trim()&&!/^(г\.?\s*)?якутск$/iu.test(raw.trim()))return [];
  const score=p=>Number(p.terms.includes(query)||p.label===query)*4+
    Number(p.terms.some(s=>s.startsWith(query)))*2+
    Number(p.point.community===feed||p.point.district===feed);
  const type=streetType(raw);
  return catalog.filter(p=>(!type||type===streetType(p.point.address)||type===streetType(p.point.name))&&
    (!query||words.every(w=>p.words.some(token=>token.startsWith(w)))))
    .sort((a,b)=>score(b)-score(a)).map(p=>p.point);
}

export function placement(raw,choice={}){
  const district=choice.district===undefined?shared(raw,'district'):choice.district;
  const community=choice.community===undefined?shared(raw,'community'):choice.community;
  return {district:districts.find(c=>c.id===district)?.id??null,community:schools.find(c=>c.id===community)?.id??'all'};
}

// У ранее сохранённых черновиков район занимал единственное поле ленты.
// Возвращаем только отличающиеся от подсказки решения автора.
export function restoredChoices(seed){
  if(!seed.draftId)return {};
  const legacy=districts.some(d=>d.id===seed.community);
  const district=legacy?seed.community:seed.district??null;
  const community=legacy?'all':seed.community;
  const guessed=placement(seed.place);
  return {...(guessed.district!==district?{district}:{}),...(guessed.community!==community?{community}:{})};
}

export function mapSearch(raw){
  const address=shared(raw,'address');
  return address?'https://yandex.ru/maps/?text='+encodeURIComponent('Якутск, '+address):null;
}
