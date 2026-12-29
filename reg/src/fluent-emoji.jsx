import {createElement} from '../vendor/ui.js';

// Только значки интерфейса. Эмодзи профиля и текст пользователей остаются текстом.
export function FluentEmoji({symbol}){
  return <i aria-hidden="true" className="fluent-emoji" data-symbol={symbol}>{symbol}</i>;
}
