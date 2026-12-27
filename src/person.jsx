import {createElement} from '../vendor/ui.js';
import {shapes} from './symbols.js';

export function Glyph({name,size=20}){
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"
    dangerouslySetInnerHTML={{__html:shapes[name]}}/>;
}
export function Avatar({person,large=false}){
  const face=person?.emoji||'😀';
  const photo=typeof person?.photo==='string'&&person.photo.startsWith('data:image/jpeg;')?person.photo:'';
  const scene=person?.sample?person.scene:'';
  return <span aria-hidden="true" className={'person-avatar'+(large?' large-face':'')} data-face={face} data-scene={scene}>
    {photo?<img alt="" src={photo}/>:<span className="face-fallback">{face}</span>}
    {(photo||['stories','walk','coffee','fish','uno'].includes(scene))&&<span className="face-tag">{face}</span>}
  </span>;
}
export function Author({person}){
  return <span className="author"><strong>{person.name||person.host||'Участник'}</strong>
    {person.sample&&person.badge&&<Glyph name="verified-check" size={16}/>}</span>;
}
