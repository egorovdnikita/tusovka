import {createElement, Fragment, useState} from '../vendor/ui.js';
import {freePlan, designs, activeUntil, quote} from '../src/promotion.mjs';
import {detectTheme} from '../src/meetings.mjs';
import {compact, icon, Action, RoundButton, timeLabel} from './ui.jsx';
import {BottomSheet} from './sheets.jsx';
import {CardFace, Hero} from './cards.jsx';

export function Studio({item,initial,close,now,pay,apply,previous,busy,error}) {
  const [choice,setChoice]=useState(initial);
  const {periods,hours,until}=freePlan(item,choice,now,previous);
  const {design}=choice;
  const price=pay?quote(item,choice,now).price:0;
  const [feedPreview,showFeed]=useState(false);
  const preview={...item,design,theme:item.theme || detectTheme(item.title,item.description || '')};

  return <BottomSheet label="Выделить встречу" close={close} centered={!compact.matches}>
    {hide=><section className="studio">
      <div className="studio-head">
        <h3>{apply?'Оформление встречи':pay?'Выделить встречу':'Предпросмотр оформления'}</h3>
        <RoundButton label="Закрыть оформление" name="close" onClick={hide}/>
      </div>
      <div className="studio-preview">
        {item.listed && <div className="preview-tabs" role="group" aria-label="Предпросмотр">
          <button type="button" aria-pressed={!feedPreview} onClick={()=>showFeed(false)}>Встреча</button>
          <button type="button" aria-pressed={feedPreview} onClick={()=>showFeed(true)}>В ленте</button>
        </div>}
        <div className="preview-stage">
          {feedPreview ? <div className="event-row" data-promoted={until?true:undefined}>
            <CardFace item={preview} top={!!until}/>
          </div> : <Hero item={preview} mini promoted={!!until}/>}
        </div>
      </div>
      <h4>Стиль карточки</h4>
      <div className="styles" role="group" aria-label="Оформление">
        {Object.entries(designs).map(([key,name])=>
          <button type="button" key={key} disabled={busy} aria-pressed={design===key}
            onClick={()=>{setChoice({...choice,design:key});showFeed(false);}}>
            <span data-design={key}>{key==='plain' && icon('minus',18)}</span>{name}
          </button>)}
      </div>
      {periods.length>0 && <>
        <h4>Продвижение в ленте</h4>
        <div className="plans" role="group" aria-label="Продвижение">
          {[0,...periods].map(period=>{
            const cost=pay&&quote(item,{design,hours:period},now).price;
            return <button key={period} type="button" disabled={busy} aria-pressed={hours===period}
              onClick={()=>{setChoice({design,hours:period,renew:!!period&&previous?.promotedHours===period&&!activeUntil(previous,now)});showFeed(true);}}>
              <span className="choice-dot">{hours===period && icon('check-circle',22)}</span>
              <span>{period?'В топе до '+period+' часов':design==='plain'?'Без продвижения':'Только оформление'}</span>
              {pay&&<strong>{cost?cost+' ₽':'Бесплатно'}</strong>}
            </button>;
          })}
        </div>
      </>}
      <p className="notice" aria-live="polite">{until
        ? (apply||pay?'Показ в топе до ':'Пример показа в ленте до ')+timeLabel(until)+'.'
        : !item.listed ? 'Закрытые встречи видны только автору.'
        : !periods.length ? 'Встреча уже началась. Продвижение недоступно.'
        : pay ? price?'Оформление действует до изменения встречи.':'Обычная публикация бесплатна.'
        : apply?'Оформление сохранится вместе со встречей.':'Здесь можно примерить оформление и посмотреть карточку в ленте.'}</p>
      <div className="studio-actions">
        {error&&<p role="alert" className="form-error">{error}</p>}
        {apply?<Action type="button" onClick={()=>{apply({design,hours,...(choice.renew&&{renew:true})});hide();}}>Применить</Action>:
          pay&&price>0?<Action type="button" disabled={busy} onClick={()=>pay({design,hours})}>
          {busy?'Проверяем заказ…':'Оплатить '+price+' ₽'}</Action>:
          <Action type="button" onClick={hide}>{pay?'Оставить без изменений':'Закрыть предпросмотр'}</Action>}
        {pay?<small>Тестовый режим · деньги не списываются.</small>:apply&&<small>{item.listed?'Оформление и продвижение бесплатны':'Оформление бесплатно'}</small>}
      </div>
    </section>}
  </BottomSheet>;
}
