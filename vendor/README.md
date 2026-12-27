# Локальные зависимости

Всё необходимое для повторной сборки сайта находится в рабочей копии.

- `ui.js` — готовый браузерный модуль с React и React DOM 19.3.1, Scheduler 0.28.0, Box UI 0.3.0. Используются BoxUIProvider, Button, IconButton, Icon, провайдер стиля и выбранная геометрия Solar Bold и Linear. Только этот модуль подготовлен однократно из локальных библиотек с помощью esbuild 0.28.2. Лицензии [React, React DOM и Scheduler](../assets/React-LICENSE.txt) и [Box UI и Solar](../assets/Box-UI-LICENSE.txt). Иконки Solar созданы 480 Design, CC BY 4.0. Набор сокращён.
- `../assets/app.css` — готовые стили кнопок и переменные Box UI из прототипа. Шрифты [Inter](../assets/Inter-regular-LICENSE.txt) и [Inter Tight](../assets/Inter-LICENSE.txt) остаются в assets.
- `parser.cjs` — локально собранные [Acorn 8.18.0](acorn-LICENSE.txt) и [acorn-jsx 5.3.2](acorn-jsx-LICENSE.txt). Парсер используется только при сборке. Преобразование поддерживает JSX проекта, включая фрагменты, атрибуты и вложенные выражения. Полноценной обработки TypeScript и сторонних плагинов нет.
- [qrcode-generator 1.4.4](../assets/QR-LICENSE.txt) в `src/qrcode.mjs` адаптирован под стандартный экспорт ES-модуля.
- В [src/tiles.mjs](../src/tiles.mjs) перенесены только `mercatorRaw` и `mercatorRaw.invert` из `src/projection/mercator.js` библиотеки d3-geo 3.1.0. Вместо импорта математических функций используются те же привязки к Math. Лицензия ISC Майка Бостока включена рядом с кодом. GeographicLib не используется.
