import {createElement,Fragment,useEffect,useRef,useState,useLayoutEffect} from '../vendor/ui.js';
import {FloatingField} from './ui.jsx';
import {Button,ActionBar,Notification} from './product.jsx';
import {FluentEmoji} from './fluent-emoji.jsx';
import {Glyph} from './person.jsx';
import {MapControls} from './map-controls.jsx';
import {cityPainter} from './city-draw.mjs';
import {cityData,pinLabel,withinCity,mapCenter,searchCity,findPoint} from './city.mjs';
import {normalizePoint,normalizeDirections} from './point.mjs';

// Каталог нужен и без графики. Слой карты не пересобираем при каждом поиске.
function useAtlas(){
  const [city,setCity]=useState(),[draw,setDraw]=useState(),[attempt,setAttempt]=useState(0);
  useEffect(()=>{
    let active=true;
    const catalog=cityData('cityCatalog');
    catalog.then(data=>{if(active)setCity(data);},()=>{if(active)setCity(null);});
    Promise.all([catalog,cityData('cityMap')]).then(([data,layers])=>{
      if(!active)return;
      const paint=cityPainter(layers,data.osm);
      setDraw(()=>paint);
    }).catch(()=>{if(active)setDraw(null);});
    return ()=>{active=false;};
  },[attempt]);
  function retry(){
    if(!city)setCity(undefined);
    setDraw(undefined);
    setAttempt(v=>v+1);
  }
  return {city,draw,retry};
}

function MapPanel({city,draw,retry,place,point,move,outside}){
  if(draw===null)return <div className="map-state" role="status">Карта не загрузилась
    <Button family="neutral" onClick={retry}>Повторить</Button>
  </div>;
  if(!draw)return <div className="map-state" role="status" aria-label="Загрузка карты"><span className="spinner"/></div>;
  const start=point||mapCenter(city,place)||{lat:62.0272,lng:129.7322};
  return <>
    <MapControls initial={start} onMove={move} draw={draw}/>
    <span className="map-pin"><FluentEmoji symbol="📍"/></span>
    {outside&&<span className="map-warning" role="status">Выбери точку в Якутске</span>}
    <a className="map-credit" href="https://www.openstreetmap.org/copyright/ru" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>
  </>;
}

export function PlaceSummary({value,edit}){
  return <button type="button" name="place" className="float-field place-summary" onClick={edit}>
    <span>{value?<><small>Где встречаемся</small>{value}</>:'Где встречаемся'}</span>
    <Glyph name="alt-arrow-right" size={20}/>
  </button>;
}

function PlaceSuggestions({options,active,pick,city,retry}){
  const scroll=useRef();
  useLayoutEffect(()=>{
    if(active<0)scroll.current.scrollTop=0;
    else scroll.current.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'});
  },[active,options[0]?.value]);
  return <div className="address-results" ref={scroll}>
    <div id="place-suggestions" role="listbox" aria-label="Подходящие адреса" className="location-options">
      {options.map((row,index)=><button type="button" key={row.value} id={'suggestion-'+index}
        role="option" tabIndex={-1} aria-selected={index===active}
        onMouseDown={event=>event.preventDefault()} onClick={()=>pick(row)}>
        <span className="place-label">{row.name}{row.address&&<small>{row.address}</small>}</span>
        {row.street&&<Glyph name="alt-arrow-right" size={16}/>}
      </button>)}
    </div>
    {city===null&&<div className="city-sources" role="status">
      Адреса не загрузились. Можно ввести вручную.
      <button type="button" onClick={retry}>Повторить</button>
    </div>}
    {!!options.length&&<div className="city-sources">
      <a href="https://fias.nalog.ru/Frontend" target="_blank" rel="noopener noreferrer">Адреса · ФИАС ФНС России</a>
      <a href="https://www.openstreetmap.org/copyright/ru" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>
    </div>}
  </div>;
}

// В истории отдельный шаг только у поиска. Родитель получает адрес по «Сохранить».
export function AddressPage({value,page,open,save,hidden}){
  const [draft,setDraft]=useState(value);
  const [query,setQuery]=useState(value.place);
  const [active,setActive]=useState(-1);
  const [error,setError]=useState(null);
  const [outside,setOutside]=useState(false);
  const {city,draw,retry}=useAtlas();
  const form=useRef();
  const anchor=useRef({place:value.place,point:value.point});
  const search=page==='search';
  const {place,point,directions}=draft;
  const results=search?searchCity(city,query,'all',40):[];
  useLayoutEffect(()=>{
    if(hidden)return;
    const input=form.current.elements.place;
    form.current.querySelector('.address-fields').scrollTop=0;
    setError(null);
    if(search){
      input.focus({preventScroll:true});
      input.select();
    }else if(page==='address'){
      input.blur();
      form.current.focus({preventScroll:true});
    }
  },[page,hidden]);
  function change(text){
    setQuery(text);
    setActive(-1);
    setError(null);
  }
  function begin(){
    if(page!=='address')return;
    change(place);
    setOutside(false);
    open('search');
  }
  function validStreet(text){
    if(!text)return false;
    if(/(?:^|[\s,;])(?:кв(?:артира)?|комн(?:ата)?|каб(?:инет)?|подъезд|этаж)\.?\s*№?\s*\d/iu.test(text)){
      setError({message:'Укажи номер помещения в отдельном поле',emoji:'📍'});
      return false;
    }
    return true;
  }
  function accept(raw,coords){
    const next=raw.trim();
    if(!validStreet(next))return;
    const changed=place.trim()!==next;
    const pin=coords===undefined?(changed?findPoint(city,next):point):coords;
    anchor.current={place:next,point:normalizePoint(pin)};
    setDraft({...anchor.current,directions:changed&&place.trim()?{}:directions});
    change(next);
    history.back();
  }
  function move(target){
    const pin=normalizePoint(target);
    setError(null);
    const inside=pin&&withinCity(city,pin);
    setOutside(!inside);
    if(!inside)return;
    // Сравниваем с выбранным зданием, а не с предыдущим пикселем перетаскивания.
    const source=anchor.current;
    const name=pinLabel(city,source.place,source.point,pin,!!source.place);
    setDraft(prev=>({place:name,point:pin,directions:prev.place&&prev.place!==name?{}:prev.directions}));
  }
  function removePin(){
    const text=place.startsWith('Точка на карте · ')?'':place;
    anchor.current={place:text,point:null};
    setOutside(false);
    setDraft({...anchor.current,directions:text?directions:{}});
  }
  function pick(row){
    if(!row.street){accept(row.value,row.point);return;}
    change(row.value+', ');
    const input=form.current.elements.place;
    input.focus({preventScroll:true});
    requestAnimationFrame(()=>input.setSelectionRange(input.value.length,input.value.length));
  }
  function keyDown(event){
    if(event.nativeEvent.isComposing)return;
    if(search&&['ArrowUp','ArrowDown'].includes(event.key)&&results.length){
      event.preventDefault();
      const step=event.key==='ArrowDown'?1:-1;
      setActive(i=>i<0?(step>0?0:results.length-1):(i+step+results.length)%results.length);
    }
    if(event.key!=='Enter'||event.target.tagName!=='INPUT')return;
    event.preventDefault();
    if(event.repeat)return;
    if(search){finishQuery();return;}
    const next={entrance:'floor',floor:'room'};
    const field=form.current.elements[next[event.target.name]];
    if(field)field.focus();else event.target.blur();
  }
  function finishQuery(){
    const row=results[active]||results.find(r=>r.value===query.trim());
    if(query.trim()===place&&active<0)accept(place);
    else if(row)pick(row);
    else accept(query);
  }
  function submit(event){
    event.preventDefault();
    if(search){finishQuery();return;}
    if(page!=='address'||outside||!validStreet(place.trim()))return;
    const details=normalizeDirections(directions);
    if(!details){setError({message:'Проверь данные адреса',emoji:'📍'});return;}
    save({place,point,directions:details});
  }
  function detail(name,label,maxLength){
    return <FloatingField name={name} label={label} maxLength={maxLength} autoComplete="off"
      enterKeyHint={name==='room'?'done':'next'} value={directions[name]||''}
      onChange={e=>{setError(null);setDraft({...draft,directions:{...directions,[name]:e.target.value}});}}/>;
  }
  return <form id="form" data-stage="address" data-searching={search} tabIndex={-1} ref={form}
    noValidate hidden={hidden} onKeyDown={keyDown} onSubmit={submit}>
    <div className="creation-fields address-fields form-scroll">
      {!search&&<div className="map-frame">
        <MapPanel city={city} draw={draw} retry={retry} place={place} point={point} move={move} outside={outside}/>
      </div>}
      <div className="address-panel">
        <FloatingField name="place" className="address-input" label="Улица и дом" value={search?query:outside?'':place}
          showLabel={!search} autoComplete="off" maxLength={120} enterKeyHint="done" role="combobox"
          aria-autocomplete="list" aria-expanded={search} aria-controls={search?'place-suggestions':undefined}
          aria-activedescendant={results[active]?'suggestion-'+active:undefined}
          onFocus={begin} onChange={e=>change(e.target.value)}
          action={search?query.trim()&&<button type="submit" className="accept-place" aria-label="Применить адрес">
            <Glyph name="check" size={24}/></button>:point&&!outside&&<button type="button" className="remove-pin"
            aria-label="Убрать точку с карты" title="Убрать точку с карты" onClick={removePin}>
            <Glyph name="close" size={18}/></button>}/>
        {search?<PlaceSuggestions options={results} active={active} pick={pick} city={city} retry={retry}/>:<>
          <div className="pair">{detail('entrance','Подъезд',12)}{detail('floor','Этаж',12)}</div>
          {detail('room','Комната или кабинет',40)}
        </>}
      </div>
    </div>
    {error&&<Notification {...error} onDismiss={()=>setError(null)}/>}
    {!search&&<ActionBar className="form-actions"><Button className="primary-pill" type="submit"
      startIcon={<Glyph name="check" size={24}/>} disabled={outside||!place.trim()}>Сохранить</Button></ActionBar>}
  </form>;
}
