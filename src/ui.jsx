import {brandSource} from '../src/artwork.mjs';
import {api} from '../src/api.mjs';
import {createElement, Button, IconButton, Icon} from '../vendor/ui.js';
import {designs} from '../src/promotion.mjs';
import {yakutskNow} from '../src/meetings.mjs';

export const board=!!api.board;
export const previewBoard=document.documentElement.dataset.deployment==='review';
export const limit=(n,min,max)=>Math.max(min,Math.min(n,max));
const themeIcons = {
  sport:'running',games:'gamepad',anime:'cat',coffee:'cup-hot',music:'music-note',photo:'camera',study:'book',other:'widget'
};
export const compact = matchMedia('(max-width:979px)');
export function designOf(item) {
  return Object.hasOwn(designs,item.design)?item.design:'plain';
}
export const icon = (name,size=20) => <Icon name={name} size={size} iconStyle={name==='alt-arrow-right'?'linear':'bold'}/>;
export function CategoryIcon({theme}) {
  return <span className={'category '+theme}><Icon name={themeIcons[theme]} size={16}/></span>;
}
export function Loader(){
  return <span className="box-button__spinner screen-loader" role="status" aria-label="Загрузка"/>;
}
export function Action({children,...props}) {
  return <Button className="action" family="static" size="l" fullWidth {...props}>{children}</Button>;
}
export function RoundButton({name,label,size=20,...props}) {
  return <IconButton family="neutral" appearance="soft" size="xs" icon={icon(name,size)}
    aria-label={label} title={label} {...props}/>;
}
export function FloatingField({label,action,multiline=false,className='',...props}) {
  const Field=multiline?'textarea':'input';
  const id=props.id||'event-'+props.name;
  return <div className={'float-field '+className}>
    <div className="field-body">
      <Field placeholder=" " {...props} id={id}/>
      <label htmlFor={id}>{label}</label>
    </div>
    {action}
  </div>;
}
export async function copyText(text,notice,notify) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const field = document.createElement('textarea');
    field.value = text;
    field.readOnly = true;
    document.querySelector('#detail').append(field);
    field.select();
    if (!document.execCommand('copy')) {notify('Скопируйте выделенный текст');return;}
    field.remove();
  }
  notify(notice);
}
export function Info({name,title,caption,children}) {
  return <div className="info">
    <span className="symbol"><Icon name={name} size={26}/></span>
    <div className="info-text"><strong>{title}</strong><small>{caption}</small></div>
    {children}
  </div>;
}
export function timeLabel(timestamp) {
  const local=new Date(timestamp+9*3600000).toISOString();
  const date=local.slice(0,10),time=local.slice(11,16);
  return date===yakutskNow().slice(0,10)?time:time+' ('+date.slice(8,10)+'.'+date.slice(5,7)+')';
}
export function brand(name) {
  const src=brandSource(name);
  if(!src)return icon(name==='Instagram'?'download':'link-round',22);
  return <img className="brand-icon" src={src} width="24" height="24" alt=""/>;
}
