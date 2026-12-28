import {smsConsent} from '../src/sms-consent.js';

// В образце нет формы, ввода номера, скриптов или отправки данных.
export function smsPage(documents){
  const email=documents?.toString().match(/href="mailto:([a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,})"/i)?.[1];
  if(!email)throw Error('Нужен адрес для отказа от СМС в реквизитах.');
  return Buffer.from(`<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="referrer" content="no-referrer">
  <meta name="robots" content="noindex,nofollow">
  <title>Согласие на получение СМС · Тусовка</title>
  <style>
    :root{color-scheme:light dark;--bg:#f5f5f5;--card:#fff;--ink:#161616;--muted:#606060;--link:#006b51}
    @media(prefers-color-scheme:dark){:root{--bg:#0a0a0a;--card:#191919;--ink:#fff;--muted:#b5b5b5;--link:#4ddaba}}
    *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:500 16px/1.45 system-ui,sans-serif}
    main{width:min(100%,588px);margin:auto;padding:32px 16px 56px}
    a{color:var(--link);text-underline-offset:3px;overflow-wrap:anywhere}
    h1,h2,p{margin:0}h1{font-size:30px;line-height:1.15;letter-spacing:-.03em;margin:24px 0 12px}
    h2{font-size:21px;line-height:1.2;letter-spacing:-.02em}p{margin-top:12px}
    section{background:var(--card);border-radius:28px;padding:24px;margin-top:20px}
    label{display:flex;gap:12px;align-items:center;cursor:pointer;min-height:52px}
    input{width:22px;height:22px;flex:none;margin:0;accent-color:var(--link)}
    .note{color:var(--muted);font-size:14px}.number,button{background:var(--bg);padding:16px;border-radius:20px;color:var(--muted);font:inherit}
    .number{margin:18px 0 12px}button{width:100%;border:none;font-weight:600;margin-top:16px;border-radius:40px}
    .terms{display:inline-block;margin:8px 0 0 34px;font-size:14px}footer{padding:20px 8px;font-size:14px}
    @media(max-width:440px){section{padding:20px}h1{font-size:26px}}
  </style>
</head>
<body>
<main>
  <a href="/">← Тусовка</a>
  <h1>Согласие на получение СМС</h1>
  <p class="note">Образец формы. Здесь нельзя ввести номер или отправить СМС.</p>
  <section aria-labelledby="example">
    <h2 id="example">Знакомство</h2>
    <div class="number">+7 ••• ••• •• ••</div>
    <label><input type="checkbox" autocomplete="off" aria-describedby="link"><span>${smsConsent}</span></label>
    <a class="terms" id="link" href="#terms">Условия получения СМС</a>
    <button type="button" disabled>Продолжить</button>
  </section>
  <section id="terms">
    <h2>Условия получения СМС</h2>
    <p>«Тусовка» отправляет только сервисные сообщения с одноразовым кодом для регистрации или входа. Рекламных и информационных рассылок нет.</p>
    <p>Чтобы запросить код, укажите свой номер, отметьте согласие и нажмите «Продолжить». Для доставки сообщения мы передаём номер и текст СМС сервису SMS Aero. Новый код отправляется только по вашему повторному запросу.</p>
    <p><strong>Как отказаться.</strong> До отправки снимите отметку согласия. Чтобы прекратить получение кодов, не запрашивайте новые. Для отзыва согласия или если код пришёл без вашего запроса, напишите «СТОП» на <a href="mailto:${email}?subject=%D0%A1%D0%A2%D0%9E%D0%9F">${email}</a>. Сам код сообщать не нужно.</p>
  </section>
  <footer><a href="/requisites.html#seller">Реквизиты и контакты</a></footer>
</main>
</body>
</html>`);
}
