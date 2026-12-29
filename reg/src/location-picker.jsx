import {createElement,Fragment,useEffect,useRef,useState,useLayoutEffect} from '../vendor/ui.js';
import {compact} from './ui.jsx';
import {Button} from './product.jsx';
import {BottomSheet} from './sheets.jsx';
import {Glyph} from './person.jsx';
import {CommunityMark} from './feed.jsx';
import {districts,schools,findCommunity} from './communities.mjs';
import {MapControls} from './map-controls.jsx';
import {cityPainter} from './city-draw.mjs';
import {cityData,pinLabel,withinCity,mapCenter,districtFor} from './city.mjs';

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

function MapPanel({value,point,confirmed,select}){
  const [atlas,setAtlas]=useState(null),[retry,setRetry]=useState(0);
  const [position,move]=useState(null);
  useEffect(()=>{
    let active=true;
    Promise.all([cityData('cityCatalog'),cityData('cityMap')]).then(([city,layers])=>{
      if(!active)return;
      const start=point||mapCenter(city,value)||{lat:62.0272,lng:129.7322};
      setAtlas({city,draw:cityPainter(layers,city.osm),start});
    }).catch(()=>{if(active)setAtlas(false);});
    return ()=>{active=false;};
  },[retry]);
  if(atlas===false)return <div className="map-state" role="status">Карта не загрузилась
    <Button family="neutral" onClick={()=>{setAtlas(null);setRetry(v=>v+1);}}>Повторить</Button>
  </div>;
  if(!atlas)return <div className="map-state" role="status" aria-label="Загрузка карты"><span className="spinner"/></div>;
  const target=position||atlas.start;
  const inside=withinCity(atlas.city,target);
  const ready=inside&&!!(point||position);
  const full=target.lat.toFixed(6)+', '+target.lng.toFixed(6);
  const place=pinLabel(atlas.city,value,point,target,confirmed);
  const prompt=inside?'Укажи точку на карте':'Выбери точку в Якутске';
  return <div className="city-map">
    <div className="map-frame">
      <MapControls initial={atlas.start} onMove={move} draw={atlas.draw}/>
      <span className="map-pin"><Glyph name="map-point" size={40}/></span>
      <a className="map-credit" href="https://www.openstreetmap.org/copyright/ru" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>
    </div>
    <div className="pin-description">{ready?place:prompt}<small>{ready&&!place.includes(full)?full:'Перемести карту или нажми на нужное место'}</small></div>
    <Button fullWidth disabled={!ready} onClick={()=>select(place,target)}>Выбрать точку</Button>
  </div>;
}

export function MapPicker({value,point,confirmed,choose,disabled}){
  return <Picker label="Точка на карте" caption={point?'Уточнить точку':'На карте'} icon="map-point" disabled={disabled}>
    {finish=><MapPanel value={value} point={point} confirmed={confirmed} select={(name,pin)=>finish(()=>choose(name,pin))}/>}
  </Picker>;
}

export function PlaceSuggestions({options,active,pick,disabled,city}){
  if(!options.length)return null;
  return <>
    <div id="place-suggestions" role="listbox" aria-label="Подходящие адреса" className="location-options">
      {options.map((row,index)=>{
        const district=districtFor(city,row.point);
        const sub=[row.address,district&&findCommunity(district).name].filter(Boolean).join(' · ');
        return <button type="button" key={row.value} id={'suggestion-'+index}
          role="option" tabIndex={-1} aria-selected={index===active} disabled={disabled}
          data-box-control="" data-appearance="ghost" onMouseDown={event=>event.preventDefault()}
          onClick={()=>pick(row)}>
          <Glyph name={row.street?'streets':'map-point'} size={20}/>
          <span className="place-label">{row.name}{sub&&<small>{sub}</small>}</span>
          {row.street&&<Glyph name="arrow-right" size={16}/>}
        </button>;
      })}
    </div>
    <div className="city-sources">
      <a href="https://fias.nalog.ru/Frontend" target="_blank" rel="noopener noreferrer">Адреса · ФИАС ФНС России</a>
      <a href="https://www.openstreetmap.org/copyright/ru" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>
    </div>
  </>;
}

export function PlaceSummary({value,edit}){
  return <button type="button" name="place" className="float-field place-summary" onClick={edit}
    aria-label={'Изменить место: '+value}>
    <span><small>Улица и дом</small>{value}</span><Glyph name="pen" size={20}/>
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

export function LocationFeeds({feed,values,choose,disabled}){
  return <section className="location-feeds" aria-label="Ленты встречи">
    <div className="location-heading"><span>Ленты · {findCommunity('all').name}</span>
    </div>
    <div className="creation-tags">
      <FeedPicker label="Район" empty="Район" icon="buildings" items={districts} disabled={disabled}
        value={values.district} feed={feed} select={id=>choose('district',id)}/>
      <FeedPicker label="Учебное заведение" empty="Вуз или колледж" icon="square-academic-cap" items={schools}
        value={values.community} feed={feed} disabled={disabled} select={id=>choose('community',id||'all')}/>
    </div>
  </section>;
}
