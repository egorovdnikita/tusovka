import {createElement} from '../vendor/ui.js';
import {emojiTint} from './emoji-tint.js';
import {guestEmoji} from './identity.js';

import {glyphs} from './glyphs.js';
import {shapes,checkPaths} from './symbols.js';

export function CheckMark({variant}){
  if(variant==='verified')return <span className="verified" role="img" aria-label="Telegram подтверждён" title="Telegram подтверждён"><Glyph name="verified-check" size={16}/></span>;
  return <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
    <path d={checkPaths[variant]} fill="currentColor" fillRule="evenodd"/>
  </svg>;
}

export function Glyph({name,size=20}){
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true"
    dangerouslySetInnerHTML={{__html:glyphs[name]||shapes[name]}}/>;
}
export const palette=[
  ['berry','Ягодный','#ffcfcf','#522937'],['honey','Медовый','#f8e7c4','#594014'],
  ['mint','Мятный','#c8efdd','#17463c'],['sky','Голубой','#c7e9ff','#183e57'],
  ['iris','Сиреневый','#dfd6ff','#3d305d'],['rose','Розовый','#ffd6ec','#542543'],
  ['slate','Серый','#e2e7ed','#343842']
];
export function avatarStyle(color,face){
  const tint=palette.find(([id])=>id===color);
  return tint?{'--avatar-color':tint[2],'--avatar-dark':tint[3]}:{'--avatar-color':emojiTint(face)};
}
export function Avatar({person,large=false}){
  const face=person?.emoji||guestEmoji();
  return <span aria-hidden="true" className={'person-avatar'+(person?.portrait?' has-portrait':'')+(large?' large-face':'')}
    data-face={face} style={avatarStyle(person?.avatarColor,face)}>
    <span className="face-fallback">{person?.portrait?<img alt="" src={person.portrait}/>:face}</span>
    {person?.portrait&&<span className="face-tag">{face}</span>}
  </span>;
}
export function Author({person,size=16}){
  return <span className="author"><strong>{person.name||person.host||'Участник'}</strong>
    {(person.verified===true||person.telegramVerified===true)&&<Glyph name="verified-check" size={size}/>}
  </span>;
}
