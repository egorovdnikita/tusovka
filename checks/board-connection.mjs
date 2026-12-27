// Фиктивные роли для SQLite в памяти, только в локальном просмотре.
export const origin='https://api.example.com';
export const invitation=value=>value==='модератор'?'c'.repeat(64):'';
export const send=async request=>fetch('http://localhost:0'+new URL(request.url).pathname+new URL(request.url).search,{
  headers:request.headers,body:request.body?await request.text():undefined,signal:request.signal,
  method:request.method,cache:'no-store',mode:'cors',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'
});
