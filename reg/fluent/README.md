# Значки интерфейса

В /reg/fluent хранятся локальные WebP Microsoft Fluent Emoji. Файлы *.motion.webp содержат кадры анимации, файлы без суффикса — статичную версию. При включённом уменьшении движения страница показывает статичный кадр. Значки, для которых Microsoft опубликовала только 3D, плавно двигаются через motion.css. Шрифтовые эмодзи, выбранные пользователями, остаются без изменений.

Источники с лицензией MIT

- [Microsoft Fluent UI Emoji Animated](https://github.com/microsoft/fluentui-emoji-animated/tree/daa0365c09795789ed2bc6e8b228c97736cb6669/assets) — анимации в формате PNG. Для камеры использован вариант Camera with flash.
- [Microsoft Fluent UI Emoji](https://github.com/microsoft/fluentui-emoji/tree/1ffb34c752ecf5d402f04cfb4b392c77f57c54bc/assets) — 3D.
- [Лицензия Microsoft](../../assets/Fluent-Emoji-LICENSE.txt).

На карте используется [Round pushpin 3D](https://github.com/microsoft/fluentui-emoji/blob/1ffb34c752ecf5d402f04cfb4b392c77f57c54bc/assets/Round%20pushpin/3D/round_pushpin_3d.png) с локальной CSS-анимацией.

Сопоставление с системными символами задаёт icons.json. Сборка включает графику в стили. В браузере нет обращений к внешним источникам. В отдельную страницу документов входит только значок конверта.
