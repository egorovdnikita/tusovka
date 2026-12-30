import {createElement,useState} from '../vendor/ui.js';
import {emojiTint} from './emoji-tint.js';
import {guestEmoji} from './identity.js';
import {useBoardImage} from './board-image.js';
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
// Фото и эмодзи выбираются независимо. При потере фото возвращаем тот же эмодзи в центр.
function AvatarFrame({face,photo,large,root,onError}){
  return <span ref={root} aria-hidden="true" className={'person-avatar'+(large?' large-face':'')}
    data-face={face} data-photo={!!photo||undefined} style={photo?undefined:{'--avatar-color':emojiTint(face)}}>
    {photo?<img alt="" src={photo} onError={onError}/>:<span className="face-fallback">{face}</span>}
    {photo&&<span className="face-tag">{face}</span>}
  </span>;
}

export function ParticipantPhoto({id,photoKey,face}){
  const {root,source,failed}=useBoardImage({id,photoKey},'participantAvatar');
  return <AvatarFrame root={root} face={face} photo={source} onError={failed}/>;
}

function PublishedAvatar({person,face,large}){
  const {root,source,failed}=useBoardImage({id:person.avatarMeeting,photoKey:person.photoKey},'participantAvatar');
  return <AvatarFrame root={root} face={face} large={large} photo={source} onError={failed}/>;
}

export function Avatar({person,large=false}){
  const [broken,setBroken]=useState(null);
  const face=person?.emoji||guestEmoji();
  if(person?.avatarMeeting&&person.photoKey)return <PublishedAvatar key={person.avatarMeeting+':'+person.photoKey}
    person={person} face={face} large={large}/>;
  const photo=typeof person?.photo==='string'&&person.photo.startsWith('data:image/jpeg;')?person.photo:'';
  return <AvatarFrame face={face} large={large}
    photo={photo===broken?'':photo} onError={()=>setBroken(photo)}/>;
}
export function Author({person}){
  return <span className="author"><strong>{person.name||person.host||'Участник'}</strong>
    {person.telegramVerified===true&&<CheckMark variant="verified"/>}</span>;
}
