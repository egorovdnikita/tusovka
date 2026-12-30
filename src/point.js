// Границы карты Якутска и точность хранения совпадают с проверкой на сервере.
export function normalizePoint(point){
  if(!point||typeof point!=='object'||Array.isArray(point)||Object.keys(point).length!==2||
    !Object.hasOwn(point,'lat')||!Object.hasOwn(point,'lng'))return null;
  const {lat,lng}=point;
  if(!Number.isFinite(lat)||!Number.isFinite(lng)||lat<61.77||lat>62.275||lng<129.38||lng>129.97)return null;
  return {lat:Math.round(lat*1e6)/1e6,lng:Math.round(lng*1e6)/1e6};
}

// Эти поля хранятся отдельно от публичного адреса. В черновик и запрос не попадают пустые строки.
export function normalizeDirections(input){
  const result={};
  for(const [key,max] of Object.entries({entrance:12,floor:12,room:40,landmark:100})){
    if(!Object.hasOwn(input,key)||input[key]===undefined)continue;
    if(typeof input[key]!=='string')return null;
    const value=input[key].trim();
    if(!value)continue;
    if([...value].length>max||!/[^\s\p{Cf}]/u.test(value)||/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(value))return null;
    result[key]=value;
  }
  return result;
}
