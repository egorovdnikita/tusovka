// Вызов из Chrome на локальной сборке с тестовыми данными. Сеть и отправка форм не нужны.
export async function checkMeetingUI(){
  const find=selector=>document.querySelector(selector);
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const checks=[];
  function check(condition,description){
    if(!condition)throw Error(description);
    checks.push(description);
  }
  if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Только локальный стенд');
  const field=find('input[name=landmark]');
  if(field){
    const label=field.labels[0];
    const raised=()=>label.getBoundingClientRect().top<field.getBoundingClientRect().top+14;
    const put=async text=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,text);
      field.dispatchEvent(new Event('input',{bubbles:true}));
      await wait(220);
    };
    const initial=field.value;
    try{
      field.blur();
      await put('');
      check(!raised()&&getComputedStyle(field,'::placeholder').opacity==='0','Пустой ориентир');
      field.focus();
      await wait(220);
      check(raised()&&getComputedStyle(field,'::placeholder').opacity!=='0'&&field.placeholder.startsWith('Например'),'Фокус и пример');
      await put('Я в жёлтой куртке у входа');
      field.blur();
      await wait(220);
      check(raised()&&!field.matches(':placeholder-shown'),'Подпись над значением');
      const value=field.value;
      find('.place-summary').click();
      await wait(500);
      check(find('#form[data-stage=address]'),'Выбор места');
      find('#side [aria-label="Назад"]').click();
      await wait(550);
      const restored=find('input[name=landmark]');
      check(restored?.value===value,'Возврат с карты');
      restored.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(restored,'');
      restored.dispatchEvent(new Event('input',{bubbles:true}));
      restored.blur();
      await wait(230);
      check(restored.labels[0].getBoundingClientRect().top>restored.getBoundingClientRect().top+14,'Очистка');
    }finally{
      const current=find('input[name=landmark]');
      if(current){
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(current,initial);
        current.dispatchEvent(new Event('input',{bubbles:true}));
      }
    }
  }else{
    const panel=find('#side'),badge=find('.person-title');
    const original=panel.scrollTop;
    panel.scrollTop=120;
    const top=panel.scrollTop;
    check(top>0,'Длинная встреча');
    for(const action of ['.organizer-card button','.sheet-close','.sheet-shade','Escape']){
      badge.click();
      await wait(460);
      const card=find('.organizer-card');
      check(card&&!card.querySelector('a')&&!card.textContent.includes('@'),'Карточка без почты и ссылок');
      if(action==='Escape')document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:action,bubbles:true,cancelable:true}));
      else find(action).click();
      await wait(540);
      check(!find('.organizer-card')&&document.activeElement===badge&&panel.scrollTop===top,'Закрытие и возврат фокуса и прокрутки · '+action);
    }
    panel.scrollTop=original;
  }
  return checks;
}
