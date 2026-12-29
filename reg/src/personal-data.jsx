import {createElement,Fragment,useLayoutEffect,useState,useRef,Button} from '../vendor/ui.js';
import {FloatingField} from './ui.jsx';
import {api} from './api.mjs';
import {normalizeEmail,supportedEmail} from './email-address.js';

function message(error){
  if(error.status===409||error.status===401)return 'Вход изменился. Обнови страницу.';
  return error.status?error.message:'Нет ответа от сервера. Проверь подключение и обнови страницу.';
}

export function StopDialog({target,dismiss,done}){
  const dialog=useRef(),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useLayoutEffect(()=>{
    const node=dialog.current;
    node.showModal();
    return ()=>node.close();
  },[]);
  async function stop(){
    if(busy)return;
    setBusy(true);
    try{
      await api.stop(target.owner,target.item?.id);
      done(target);
    }catch(e){setError(message(e));setBusy(false);}
  }
  return <dialog className="stop-dialog" ref={dialog} aria-labelledby="stop-heading"
    onCancel={e=>{e.preventDefault();if(!busy)dismiss();}}>
    <h3 id="stop-heading">{target.item?'Прекратить показ встречи?':'Прекратить показ всех встреч?'}</h3>
    <p>{target.item?'«'+target.item.title+'» исчезнет из ленты.':'Все твои активные встречи исчезнут из ленты.'} Ссылки и фото перестанут открываться. Записи сохранятся, вернуть их в ленту нельзя.</p>
    {error&&<p role="alert">{error}</p>}
    <Button family="neutral" className="soft-pill" onClick={dismiss} disabled={busy}>Отмена</Button>
    <Button family="neutral" className="soft-pill caution" onClick={stop} disabled={busy}>{busy?'Подожди…':'Прекратить показ'}</Button>
  </dialog>;
}

function download(copy){
  const file=new Blob([JSON.stringify(copy,null,2)],{type:'application/json'});
  const link=document.createElement('a');
  link.href=URL.createObjectURL(file);
  link.download='tusovka-data.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}

function OtherSessions({user}){
  const [confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[notice,inform]=useState('');
  async function revoke(){
    if(busy)return;
    setBusy(true);
    try{
      await api.logoutOthers(user.id);
      setConfirm(false);
      inform('Другие сеансы завершены. Здесь ты остаёшься в профиле.');
    }catch(e){inform(message(e));}
    finally{setBusy(false);}
  }
  return <div>
    <h3>Другие устройства</h3>
    {confirm?<><p>Выйти из профиля во всех других браузерах и на других устройствах? Старые коды из писем перестанут действовать. Здесь вход сохранится.</p>
      <Button type="button" family="neutral" className="soft-pill" disabled={busy}
        onClick={()=>{setConfirm(false);inform('');}}>Отмена</Button>
      <Button type="button" family="neutral" className="soft-pill caution" disabled={busy} onClick={revoke}>
        {busy?'Завершаем…':'Завершить другие сеансы'}
      </Button></>:<Button type="button" family="neutral" className="soft-pill"
        onClick={()=>{inform('');setConfirm(true);}}>Выйти на других устройствах</Button>}
    {notice&&<p role="status">{notice}</p>}
  </div>;
}

export function PersonalData({user,onStop,onRemoved}){
  const [mode,setMode]=useState('view'),[email,setEmail]=useState(''),[code,setCode]=useState('');
  const [challenge,setChallenge]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const address=normalizeEmail(email);
  const unsupported=!!address&&!supportedEmail(address);
  function reset(step){
    setMode(step);setCode('');setChallenge('');setError('');setEmail('');
  }
  async function run(action){
    if(busy)return;
    setBusy(true);
    setError('');
    try{await action();}
    catch(e){setError(message(e));}
    finally{setBusy(false);}
  }
  function submit(event){
    event.preventDefault();
    if(challenge){
      if(!/^\d{6}$/.test(code))return;
      run(async()=>{
        const result=await api.removeProfile(user.id,challenge,code);
        if(result.removed)onRemoved(user.id);
      });
    }else if(address&&!unsupported){
      run(async()=>{
        const result=await api.requestRemoval(user.id,address);
        setChallenge(result.id);
      });
    }
  }
  const section=useRef();
  useLayoutEffect(()=>{
    const panel=section.current.closest('#side');
    if(panel)panel.scrollTop=0;
    if(mode==='remove')section.current.querySelector('h3')?.focus({preventScroll:true});
  },[mode,challenge]);
  return <section ref={section} className="personal-data">
    {mode==='view'?<>
      <div>
        <h3>Копия данных</h3>
        <p>В файле JSON будут профиль, встречи, отклики, твои жалобы и отметки о документах. Без фотографий. Храни файл в безопасном месте.</p>
        <Button family="neutral" className="soft-pill" disabled={busy} onClick={()=>run(async()=>download(await api.copy(user.id)))}>
          {busy?'Готовим файл…':'Скачать данные'}
        </Button>
        {error&&<p role="alert">{error}</p>}
      </div>
      <div>
        <h3>Показ встреч</h3>
        <p>Можно снять все встречи сразу или одну через меню «…» в её карточке. Профиль останется.</p>
        <Button family="neutral" className="soft-pill" disabled={busy} onClick={onStop}>Снять все встречи</Button>
      </div>
      <OtherSessions user={user}/>
      <div>
        <h3>Управление профилем</h3>
        <p><a href="/requisites.html#removal" target="_blank" rel="noopener noreferrer">Как отозвать согласие или направить запрос</a></p>
        <Button family="neutral" className="soft-pill caution" disabled={busy} onClick={()=>reset('remove')}>Удалить профиль</Button>
      </div>
    </>:<form onSubmit={submit}>
      <h3 tabIndex={-1}>Удалить профиль?</h3>
      <p>Это навсегда. Удалятся профиль, все твои встречи с фотографиями, отклики и твои жалобы. На всех устройствах завершится вход.</p>
      <p>Фото профиля удалится с сервера и из этого браузера. На других устройствах очисти данные сайта самостоятельно. Копии у других людей могут остаться.</p>
      {challenge?<><p>Код отправлен на {address}. Он действует 5 минут. Введи его и подтверди удаление.</p>
        <FloatingField label="Код удаления" name="removal-code" inputMode="numeric" autoComplete="off"
          required maxLength={6} value={code} disabled={busy} onChange={e=>setCode(e.target.value.replace(/\D/g,''))}/>
      </>:<FloatingField label="Почта профиля" name="removal-email" type="email" autoComplete="email" maxLength={254}
        required value={email} disabled={busy} aria-invalid={unsupported||undefined}
        aria-describedby={unsupported?'removal-email-error':undefined} onChange={e=>{setEmail(e.target.value);setError('');}}/>}
      {!challenge&&unsupported&&<p id="removal-email-error" role="status">
        Код на этот домен не отправляется. <a href="/requisites.html#removal" target="_blank" rel="noopener noreferrer">Как запросить удаление без кода</a>
      </p>}
      {error&&<p role="alert">{error}</p>}
      <Button family="neutral" className="soft-pill" type="button" disabled={busy} onClick={()=>reset('view')}>Отмена</Button>
      <Button family="neutral" className="soft-pill caution" type="submit" disabled={busy||(challenge?code.length!==6:!address||unsupported)}>
        {busy?'Подожди…':challenge?'Удалить навсегда':'Получить код удаления'}
      </Button>
      {challenge&&<button type="button" className="profile-refresh" disabled={busy} onClick={()=>reset('remove')}>Запросить другой код</button>}
    </form>}
  </section>;
}
