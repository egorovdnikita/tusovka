import {createElement,useState} from '../vendor/ui.js';
import {emojiTint} from './emoji-tint.js';
import {guestEmoji} from './identity.js';
import {useBoardImage} from './board-image.js';
import {shapes,checkPaths} from './symbols.js';

export function CheckMark({variant}){
  return <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
    <path d={checkPaths[variant]} fill="currentColor" fillRule="evenodd"/>
  </svg>;
}

export function Glyph({name,size=20}){
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"
    dangerouslySetInnerHTML={{__html:shapes[name]}}/>;
}
// Фото и эмодзи выбираются независимо. При потере фото возвращаем тот же эмодзи в центр.
function AvatarFrame({face,photo,large,scene='',root,onError}){
  return <span ref={root} aria-hidden="true" className={'person-avatar'+(large?' large-face':'')}
    data-face={face} data-scene={scene} style={{backgroundColor:emojiTint(face)}}>
    {photo?<img alt="" src={photo} onError={onError}/>:<span className="face-fallback">{face}</span>}
    {(photo||scene)&&<span className="face-tag">{face}</span>}
  </span>;
}

function PublishedAvatar({person,face,large}){
  const {root,source,failed}=useBoardImage({id:person.avatarMeeting,version:person.version},'avatar');
  return <AvatarFrame root={root} face={face} large={large} photo={source} onError={failed}/>;
}

export function Avatar({person,large=false}){
  const [broken,setBroken]=useState(null);
  const face=person?.emoji||guestEmoji();
  if(person?.avatarMeeting)return <PublishedAvatar key={person.avatarMeeting+':'+person.version}
    person={person} face={face} large={large}/>;
  const photo=typeof person?.photo==='string'&&person.photo.startsWith('data:image/jpeg;')?person.photo:'';
  return <AvatarFrame face={face} large={large} scene={person?.sample?person.scene:''}
    photo={photo===broken?'':photo} onError={()=>setBroken(photo)}/>;
}
export function Author({person}){
  return <span className="author"><strong>{person.name||person.host||'Участник'}</strong>
    {person.sample&&person.badge&&<CheckMark variant="verified"/>}</span>;
}
