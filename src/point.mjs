import {normalizePoint} from './point.js';
export {normalizePoint,normalizeDirections} from './point.js';

export function pointLink(point){
  const value=normalizePoint(point);
  if(!value)return null;
  const pair=value.lng+','+value.lat;
  return 'https://yandex.ru/maps/?ll='+pair+'&z=18&pt='+pair+',pm2rdm';
}
