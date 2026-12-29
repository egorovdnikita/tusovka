import {createElement,Fragment,useRef,useState,useLayoutEffect} from '../vendor/ui.js';
import {compact} from './ui.jsx';
import {Button} from './product.jsx';
import {BottomSheet} from './sheets.jsx';
import {Glyph} from './person.jsx';
import {CommunityMark} from './feed.jsx';
import {districts,schools,findCommunity} from './communities.mjs';
import {suggestPlaces,mapSearch,formatPlace} from './location.mjs';

function Picker({label,caption,icon,disabled,children}){
  const [open,setOpen]=useState(false);
  const trigger=useRef();
  useLayoutEffect(()=>{
    if(!open)trigger.current?.focus({preventScroll:true});
  },[open]);
  return <div className="location-picker">
    <Button family="neutral" className="chip" size="xxs" disabled={disabled}
      aria-label={label===caption?label:label+': '+caption} aria-haspopup="dialog" aria-expanded={open}
      startIcon={<Glyph name={icon} size={20}/>} endIcon={<Glyph name="alt-arrow-down" size={16}/>}
      onClick={event=>{trigger.current=event.currentTarget;setOpen(true);}}>{caption}</Button>
    {open&&<BottomSheet label={label} centered={!compact.matches} close={()=>setOpen(false)}>
      {(hide,exit)=><section className="location-sheet">
        <h2>{label}</h2>
        {children(done=>exit(()=>{setOpen(false);done();}))}
      </section>}
    </BottomSheet>}
  </div>;
}

function PlaceLabel({point}){
  return <span className="place-label">{point.name}<small>{point.address} · {findCommunity(point.district).name}</small></span>;
}

function Catalog({feed,onPick}){
  const [text,setText]=useState('');
  const matches=suggestPlaces(text,feed);
  const list=useRef();
  useLayoutEffect(()=>{list.current.scrollTop=0;},[text]);
  return <div className="place-catalog">
    <div className="float-field">
      <input autoComplete="off" maxLength={120} value={text} type="search" aria-label="Название или адрес"
        placeholder="Название или адрес" onChange={event=>setText(event.target.value)}
        onKeyDown={e=>{
          if(e.key!=='Enter'||e.nativeEvent.isComposing)return;
          e.preventDefault();
          if(matches.length===1)onPick(formatPlace(matches[0]));
        }}/>
    </div>
    <div className="location-options" ref={list}>
      {matches.map(point=><button key={point.id} type="button" data-box-control="" data-appearance="ghost"
        onClick={()=>onPick(formatPlace(point))}><Glyph name="map-point" size={24}/><PlaceLabel point={point}/></button>)}
      {!matches.length&&<>
        <p role="status">В справочнике нет такого места</p>
        <button type="button" data-box-control="" data-appearance="ghost" onClick={()=>onPick(text.trim())}>
          <Glyph name="pen" size={24}/><span>Оставить как есть<small>{text.trim()}</small></span>
        </button>
      </>}
    </div>
  </div>;
}

export function CatalogPicker({feed,pick,disabled}){
  return <Picker label="Места Якутска" caption="Места Якутска" icon="map-point" disabled={disabled}>
    {finish=><Catalog feed={feed} onPick={value=>finish(()=>pick(value))}/>}
  </Picker>;
}

export function PlaceSuggestions({options,active,pick,disabled}){
  if(!options.length)return null;
  return <div id="place-suggestions" role="listbox" aria-label="Подходящие места" className="location-options">
    {options.map((point,index)=><button type="button" key={point.id} id={'suggestion-'+index}
      role="option" tabIndex={-1} aria-selected={index===active} disabled={disabled}
      data-box-control="" data-appearance="ghost" onMouseDown={event=>event.preventDefault()}
      onClick={()=>pick(formatPlace(point))}>
      <Glyph name="map-point" size={20}/><PlaceLabel point={point}/>
    </button>)}
  </div>;
}

export function PlaceSummary({value,edit}){
  return <button type="button" name="place" className="float-field place-summary" onClick={edit}
    aria-label={'Изменить место: '+value}>
    <span><small>Где встречаемся?</small>{value}</span><Glyph name="pen" size={20}/>
  </button>;
}

function FeedPicker({label,empty,items,icon,feed,value,select,disabled}){
  const selected=items.find(c=>c.id===value);
  return <Picker label={label} caption={selected?.name||empty} icon={icon} disabled={disabled}>
    {finish=><div className="location-options">
      <button type="button" aria-pressed={!selected} data-box-control="" data-appearance="ghost"
        onClick={()=>finish(()=>select(null))}>
        <span>Не указывать</span>{!selected&&<Glyph name="check-circle" size={24}/>}
      </button>
      {items.map(item=><button key={item.id} type="button" data-appearance="ghost" data-box-control=""
        aria-pressed={item===selected} onClick={()=>finish(()=>select(item.id))}>
        <CommunityMark place={item}/>
        <span>{item.name}{item.id===feed&&<small>Текущая лента</small>}</span>
        {item===selected&&<Glyph name="check-circle" size={24}/>}
      </button>)}
    </div>}
  </Picker>;
}

export function LocationFeeds({feed,place,values,choose,disabled}){
  const map=mapSearch(place);
  return <section className="location-feeds" aria-label="Ленты встречи">
    <div className="location-heading"><span>Ленты · {findCommunity('all').name}</span>
      {map&&<a href={map} target="_blank" rel="noopener noreferrer" aria-label="Проверить адрес на Яндекс Картах">
        На карте <Glyph name="arrow-right-up" size={16}/>
      </a>}
    </div>
    <div className="creation-tags">
      <FeedPicker label="Район" empty="Район" icon="buildings" items={districts} disabled={disabled}
        value={values.district} feed={feed} select={id=>choose('district',id)}/>
      <FeedPicker label="Учебное заведение" empty="Вуз или колледж" icon="square-academic-cap" items={schools}
        value={values.community} feed={feed} disabled={disabled} select={id=>choose('community',id||'all')}/>
    </div>
  </section>;
}
