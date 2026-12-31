import {api} from '../src/api.mjs';
import {Button,IconButton} from './product.jsx';
import {createElement,useLayoutEffect,useRef} from '../vendor/ui.js';
import {Glyph} from './person.jsx';

export const board=!!api.board;
export const limit=(n,min,max)=>Math.max(min,Math.min(n,max));
const themeIcons = {
  sport:'running',games:'gamepad',anime:'cat',coffee:'cup-hot',music:'music-note',photo:'camera',study:'book',other:'widget'
};
export const compact = matchMedia('(max-width:1023px)');
export function CategoryIcon({theme}) {
  return <span className={'category '+theme}><Glyph name={themeIcons[theme]} size={20}/></span>;
}
export function Loader(){
  return <span className="box-button__spinner screen-loader" role="status" aria-label="Загрузка"/>;
}
export function Action({children,...props}) {
  return <Button className="action" family="static" size="l" fullWidth {...props}>{children}</Button>;
}
export function RoundButton({name,label,size=20,...props}) {
  return <IconButton family="neutral" appearance="soft" size="xs" icon={<Glyph name={name} size={size}/>}
    aria-label={label} title={label} {...props}/>;
}
export function FloatingField({label,example,action,multiline=false,className='',showLabel=true,...props}) {
  const Field=multiline?'textarea':'input';
  const id=props.id||'event-'+props.name;
  const field=useRef();
  useLayoutEffect(()=>{
    // При переносе из быстрого ввода оставляем видимым конец длинной строки.
    const input=field.current;
    if((input.name==='title'||input.name==='place')&&input!==document.activeElement)input.scrollLeft=input.scrollWidth;
  },[]);
  return <div className={'float-field '+className}>
    <div className="field-body" data-label={showLabel}>
      <Field ref={field} aria-label={label} placeholder={showLabel?example||' ':label} {...props} id={id}/>
      {showLabel&&<label htmlFor={id}>{label}</label>}
    </div>
    {action}
  </div>;
}
