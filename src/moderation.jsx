import {api} from '../src/api.mjs';
import {createElement, Fragment, useEffect, useState, Button} from '../vendor/ui.js';
import {Action, FloatingField} from './ui.jsx';
import {Cover} from './cards.jsx';

export function ReviewQueue({reload}){
  const [rows,show]=useState(null);
  const [error,fail]=useState('');
  const [busy,wait]=useState(false);
  async function refresh(row,decision){
    wait(true);fail('');show(null);
    try{
      if(row){await api.decide(row,decision);reload();}
      const data=await api.queue();
      if(!document.hidden)show(data);
    }catch{fail('Не удалось проверить очередь. Обновите список жалоб.');}
    finally{wait(false);}
  }
  useEffect(()=>{
    const clear=()=>{if(document.hidden)show(null);};
    document.addEventListener('visibilitychange',clear);
    return ()=>document.removeEventListener('visibilitychange',clear);
  },[]);
  useEffect(()=>{
    if(!rows?.length)return;
    const timer=setTimeout(()=>show(null),60000);
    return ()=>clearTimeout(timer);
  },[rows]);
  return <section className="review">
    <Button family="neutral" size="s" disabled={busy} onClick={()=>refresh()}>Обновить жалобы</Button>
    {error && <p role="alert">{error}</p>}
    {rows && !rows.length && <p>Нет открытых жалоб</p>}
    {rows?.map(row=><div className="review-row" key={row.id}>
      <small>Жалоба №{row.id} · {row.reason}</small>
      {row.state==='current'?<>
        {row.photo && <Cover item={{id:row.meeting,version:row.version,photo:true,listed:true,theme:row.theme}}/>}
        <strong>{row.title}</strong>
        <p>{[row.place,row.description,row.host,row.group].filter(Boolean).join(' · ')}</p>
        <Button size="s" family="neutral" onClick={()=>refresh(row,'keep')}>Оставить</Button>
        <Button size="s" family="static" onClick={()=>refresh(row,'hide')}>Скрыть встречу</Button>
      </>:<Button size="s" family="neutral" onClick={()=>refresh(row,row.state)}>
        {row.state==='removed'?'Удалена · закрыть жалобу':'Версия изменилась · закрыть жалобу'}</Button>}
    </div>)}
  </section>;
}

export function Access({restart}){
  const [message,show]=useState('');
  const [busy,wait]=useState(false);
  async function submit(event){
    event.preventDefault();
    const field=event.currentTarget.elements.invite;
    const code=field.value.trim();
    field.value='';
    if(busy)return;
    wait(true);
    try{
      await api.login(code,()=>restart(true));
      restart(false);
    }catch{show('Войти не удалось. Проверьте приглашение, срок и соединение.');wait(false);}
  }
  return <form className="mine" onSubmit={submit} autoComplete="off">
    <p>Вход для модератора</p>
    <small>Сессия действует до 15 минут или до перезагрузки страницы.</small>
    <FloatingField name="invite" type="password" label="Код приглашения" autoComplete="off" required maxLength={64}/>
    {message && <p role="alert">{message}</p>}
    <Action type="submit" disabled={busy}>{busy?'Проверка…':'Войти'}</Action>
  </form>;
}
