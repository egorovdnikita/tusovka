import {createElement,Fragment,useEffect,useRef,useState,useLayoutEffect} from '../vendor/ui.js';
import {compact,FloatingField} from './ui.jsx';
import {Button,ActionBar,Notification} from './product.jsx';
import {BottomSheet} from './sheets.jsx';
import {Glyph} from './person.jsx';
import {CommunityMark,ChoiceRow} from './feed.jsx';
import {schools} from './communities.mjs';
import {MapControls} from './map-controls.jsx';
import {cityPainter} from './city-draw.mjs';
import {cityData,pinLabel,withinCity,mapCenter,searchCity,findPoint} from './city.mjs';
import {schoolForAddress} from './location.mjs';
import {normalizePoint,normalizeDirections} from './point.mjs';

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

function SchoolRows({value,select}){
  return <>{['Вузы','Колледжи'].map(section=>
    <ChoiceRow key={section} label={section} value={value}>
      {schools.filter(s=>s.section===section).map(school=>
        <Button key={school.id} size="xxs" family="neutral" className="chip" data-community={school.id}
          aria-pressed={value===school.id} title={school.about} startIcon={<CommunityMark place={school}/>}
          onClick={()=>select(value===school.id?'all':school.id)}>{school.name}</Button>)}
    </ChoiceRow>)}</>;
}

// Только «Сохранить» меняет родительскую форму. У поиска и карты свой шаг истории.
export function AddressPage({value,page,open,feed,save,hidden}){
  const [draft,setDraft]=useState(value);
  const [query,setQuery]=useState(value.place);
  const [active,setActive]=useState(-1);
  const [error,setError]=useState(null);
  const [city,setCity]=useState();
  const form=useRef();
  const search=page==='search';
  const {place,point,directions,school}=draft;
  const community=school??schoolForAddress(city,place,point);
  const results=search?searchCity(city,query,feed,40):[];
  useEffect(()=>{
    if(city!==undefined)return;
    let alive=true;
    cityData('cityCatalog').then(data=>{if(alive)setCity(data);}).catch(()=>{if(alive)setCity(null);});
    return ()=>{alive=false;};
  },[city]);
  useLayoutEffect(()=>{
    if(hidden)return;
    const input=form.current.elements.place;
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
    setDraft({...draft,place:next,point:normalizePoint(pin),
      directions:changed&&place.trim()?{}:directions,school:changed&&school==='all'?undefined:school});
    change(next);
    history.back();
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
    if(page!=='address'||!validStreet(place.trim()))return;
    if(community==='all'){
      setError({message:'Выбери вуз или колледж',emoji:'📍'});
      form.current.querySelector('.choice-row button')?.focus();
      return;
    }
    const details=normalizeDirections(directions);
    if(!details){setError({message:'Проверь данные адреса',emoji:'📍'});return;}
    save({...draft,community,directions:details});
  }
  function detail(name,label,maxLength){
    return <FloatingField name={name} label={label} maxLength={maxLength} autoComplete="off"
      enterKeyHint={name==='room'?'done':'next'} value={directions[name]||''}
      onChange={e=>{setError(null);setDraft({...draft,directions:{...directions,[name]:e.target.value}});}}/>;
  }
  return <form id="form" data-stage="address" data-searching={search} tabIndex={-1} ref={form}
    noValidate hidden={hidden} onKeyDown={keyDown} onSubmit={submit}>
    <div className="creation-fields address-fields form-scroll">
      <FloatingField name="place" className="address-input" label="Улица и дом" value={search?query:place}
        showLabel={!search} autoComplete="off" maxLength={120} enterKeyHint="done" role="combobox"
        aria-autocomplete="list" aria-expanded={search} aria-controls={search?'place-suggestions':undefined}
        aria-activedescendant={results[active]?'suggestion-'+active:undefined}
        onFocus={begin} onChange={e=>change(e.target.value)}
        action={search&&query.trim()?<button type="submit" className="accept-place" aria-label="Применить адрес">
          <Glyph name="check" size={24}/></button>:null}/>
      {search?<PlaceSuggestions options={results} active={active} pick={pick} city={city} retry={()=>setCity(undefined)}/>:<>
        <div className="pair">{detail('entrance','Подъезд',12)}{detail('floor','Этаж',12)}</div>
        {detail('room','Комната или кабинет',40)}
        <div className="creation-tags">
          <Button family="neutral" className="chip" size="xxs" aria-haspopup="dialog" aria-expanded={page==='map'}
            startIcon={<Glyph name="map-point" size={20}/>} onClick={()=>open('map')}>
            {point?'Уточнить точку':'На карте'}
          </Button>
          {point&&<button type="button" className="remove-pin" aria-label="Убрать точку с карты"
            onClick={()=>setDraft({...draft,point:null})}><Glyph name="close" size={18}/></button>}
        </div>
        <SchoolRows value={community} select={id=>{setDraft({...draft,school:id});setError(null);}}/>
      </>}
    </div>
    {error&&<Notification {...error} onDismiss={()=>setError(null)}/>}
    {!search&&<ActionBar className="form-actions"><Button className="primary-pill" type="submit"
      startIcon={<Glyph name="check" size={24}/>} disabled={!place.trim()}>Сохранить</Button></ActionBar>}
    {page==='map'&&<BottomSheet label="Точка на карте" centered={!compact.matches} close={()=>history.back()}>
      {(hide,exit)=><section className="location-sheet"><h2>Точка на карте</h2>
        <MapPanel value={place} point={point} confirmed={!!place} select={(label,pin)=>exit(()=>accept(label,pin))}/>
      </section>}
    </BottomSheet>}
  </form>;
}
