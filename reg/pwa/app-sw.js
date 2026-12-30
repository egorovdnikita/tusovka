// В памяти воркера только статичный текст. Лента, ответы API и ввод пользователя не сохраняются.
const offline=`<!doctype html>
<html lang="ru">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<title>Тусовка · Нет сети</title>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,__FAVICON_SVG__">
<style>
  :root{background:#f5f5f5;color:#0a0a0a;font:500 16px/1.4 ui-rounded,system-ui,sans-serif}
  @media(prefers-color-scheme:dark){:root{background:#0a0a0a;color:#f5f5f5}}
  body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;text-align:center}
  main{max-width:320px;padding:24px}h1{margin:0;font-size:28px}p{margin:8px 0 24px}
  a{display:block;background:#0a0a0a;color:#fff;font-weight:600;text-decoration:none;padding:16px;border-radius:40px}
  @media(prefers-color-scheme:dark){a{background:#fff;color:#0a0a0a}}
</style>
<main><h1>Нет сети</h1><p>Проверь подключение к интернету и попробуй снова.</p><a href="/">Обновить</a></main>
</html>`;
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.mode!=='navigate'||request.method!=='GET')return;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin||url.search||!['/','/index.html'].includes(url.pathname))return;
  event.respondWith(fetch(request,{cache:'no-store'}).catch(()=>new Response(offline,{
    status:503,
    headers:{
      'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
    }
  })));
});

// Не читаем payload и не раскрываем на заблокированном экране, кто, где и когда встречается.
self.addEventListener('push',event=>{
  event.waitUntil(self.registration.showNotification('Тусовка',{
    body:'В твоих встречах есть обновления',icon:'/icon-192.png?v=2',tag:'tusovka-notifications',lang:'ru'
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=new URL('/#notifications',self.location.origin).href;
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    // Не перенаправляем текущую вкладку с формой, кодом подтверждения или черновиком.
    const inbox=windows.find(client=>client.url===target);
    if(inbox){
      try{return await inbox.focus();}catch{}
    }
    return self.clients.openWindow(target);
  })());
});
