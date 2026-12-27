# Локальные зависимости


- `ui.js` — готовый браузерный модуль с React и React DOM 19.3.1, Scheduler 0.28.0, Box UI 0.3.0. Используются BoxUIProvider, Button, IconButton, Icon, провайдер стиля и выбранная геометрия Solar Bold и Linear. Этот модуль подготовлен однократно из локальных библиотек с помощью esbuild 0.28.2. Лицензии [React, React DOM и Scheduler](../assets/React-LICENSE.txt) и [Box UI и Solar](../assets/Box-UI-LICENSE.txt). Иконки Solar созданы 480 Design, CC BY 4.0. Набор сокращён.
- `../assets/app.css` — готовые стили кнопок и переменные Box UI из прототипа. Шрифты [Inter](../assets/Inter-regular-LICENSE.txt) и [Inter Tight](../assets/Inter-LICENSE.txt) остаются в assets.
- [qrcode-generator 1.4.4](../assets/QR-LICENSE.txt) в `src/qrcode.mjs` адаптирован под стандартный экспорт ES-модуля.

JSX собирает esbuild из devDependencies. Версию фиксирует package-lock.json. Установите зависимости командой npm ci.
