// Клавиши каркаса: только системные действия. Игровые клавиши добавляет студия
// под свою механику — здесь их быть не должно.
//
// Привязка идёт по e.code, а не по e.key: у e.key значение зависит от раскладки,
// и на русской раскладке «m» превращается в «ь» — кнопка молча перестаёт работать.

/** Системные действия каркаса: звук и пауза. */
export const SYSTEM_KEYS = Object.freeze({
  KeyM: 'mute',
  Escape: 'pause',
  KeyP: 'pause',
});

/**
 * Что сделать по нажатию клавиши.
 * @param {string} code значение event.code ('KeyM', 'Digit1', 'Space')
 * @returns {string|null} системное действие или null
 */
export function systemKey(code) {
  const c = String(code ?? '');
  if (SYSTEM_KEYS[c]) return SYSTEM_KEYS[c];
  // цифры для действий игры: студия трактует их под свою механику
  const digit = /^Digit([1-9])$/.exec(c);
  return digit ? 'digit' + digit[1] : null;
}

/** Привязка слушателя: одна подписка, возврат функции отписки. */
export function bindKeys(target, onKey) {
  const handler = (e) => {
    const action = systemKey(e.code);
    if (action) onKey?.(action, e);
  };
  target?.addEventListener?.('keydown', handler);
  return () => target?.removeEventListener?.('keydown', handler);
}
