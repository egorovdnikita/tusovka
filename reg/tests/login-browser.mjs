// Запускать в Chrome на локальной REG-сборке, открыв заполненный черновик гостя.
// Каждый вариант начинается с нового гостевого сеанса. Запросы не покидают вкладку.
export async function checkLoginFlow(register=false){
  if(!['127.0.0.1','localhost'].includes(location.hostname)||location.hash!=='#create')
    throw Error('Нужен локальный редактор');
  const find=s=>document.querySelector(s);
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const checks=[];
  function check(condition,label){
    if(!condition)throw Error(label);
    checks.push(label);
  }
  async function click(selector){
    const element=find(selector);
    if(!element||element.disabled)throw Error(selector);
    element.focus({preventScroll:true});
    element.click();
    await wait(380);
  }
  function enter(selector,value){
    const field=find(selector);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,value);
    field.dispatchEvent(new Event('input',{bubbles:true}));
  }
  const address='test-'+crypto.randomUUID()+'@mail.ru';
  const user={id:'a'.repeat(32),name:'Лис',emoji:'🦊',statusEmoji:'⚡',school:'svfu',verified:true};
  const signed={user,expires:Date.now()+3600000};
  const original=window.fetch,submit='.auth-sheet [type=submit]';
  const draft=()=>['title','landmark','date','time'].map(name=>find('[name='+name+']').value).join('|');
  const before=draft();
  let session={user:null},sent=0,published=false,consent=false;
  window.fetch=async(url,options)=>{
    const data=JSON.parse(options.body);
    const response=(payload,status=200)=>new Response(JSON.stringify(payload),{status});
    if(url==='/auth-api/start'){
      sent++;
      return response({id:'test',retryAfter:60,expiresAt:Date.now()+300000});
    }
    if(url==='/auth-api/verify'){
      if(data.code!=='012345')return response({error:'code'},400);
      session=register?{user:null,pendingId:'mock',expires:Date.now()+300000}:signed;
      return response(session);
    }
    if(url==='/auth-api/session')return response(session);
    if(url==='/auth-api/profile'){
      consent=data.pendingId==='mock'&&data.adult===true&&!!data.agreement&&!!data.privacy;
      session=signed;
      return response({...signed,created:true});
    }
    if(data.op==='list')return response([]);
    if(data.op==='save')published=true;
    return response({},400);
  };
  try{
    const trigger='#form [type=submit]';
    const scroll=find('.creation-fields');
    scroll.scrollTop=scroll.scrollHeight;
    const top=scroll.scrollTop;
    await click(trigger);
    await click('.auth-cancel');
    check(!find('.auth-sheet')&&document.activeElement===find(trigger)&&scroll.scrollTop===top,'Отмена и фокус');
    await click(trigger);
    enter('.auth-sheet input',address);
    const sheet=find('.sheet-body');
    await click(submit);
    check(find('.sheet-body')===sheet&&find('.resend-button').disabled,'Один диалог и пауза');
    await click('.auth-sheet .sheet-actions button:last-child');
    check(find('.auth-sheet input').value===address,'Возврат к адресу');
    await click(submit);
    check(sent===1,'Повторный переход без второго письма');
    enter('.code-boxes input','111111');
    await click(submit);
    check(find('.auth-sheet h2').textContent==='Код не подошёл'&&find(submit).disabled,'Повтор после ошибки');
    enter('.code-boxes input','01 23 45');
    await click(submit);
    if(register){
      const next='.registration-age button';
      for(const input of document.querySelectorAll('.registration-age input')){
        check(find(next).disabled,'Нужны все отметки');
        input.click();
        await wait(20);
      }
      await click(next);
      check(!find('.round-check')&&find('[name=nickname]'),'Знакомство без повторных отметок');
      enter('[name=nickname]',user.name);
      await click('.school-field');
      await click('.school-picker button:not(.chip)');
      await click('.profile-form [type=submit]');
      check(consent,'Согласия привязаны к регистрации');
    }
    check(!published&&before===draft()&&find('.publish-alias .author svg'),'Заполненный черновик с галочкой до публикации');
    return checks;
  }finally{window.fetch=original;}
}
