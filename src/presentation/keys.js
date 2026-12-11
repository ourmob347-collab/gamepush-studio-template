// Клавиши для десктопа: цифры — действия, пробел — кофе в смене и подтверждение вне неё.
// Чистая функция: проверку держит тест, а не ручной клик.

const DIGITS = { 1: 'scan', 2: 'pack', 3: 'cash', 4: 'return' };

/** Что сделать по нажатию клавиши при таком статусе смены, или null. */
export function keyAction(key, status) {
  const k = String(key ?? '');
  if (k === 'm' || k === 'M') return 'mute';
  if (DIGITS[k] && status === 'working') return DIGITS[k];
  if (k === ' ' || k === 'Enter' || k === 'Spacebar') return status === 'working' ? 'coffee' : 'confirm';
  if ((k === 'c' || k === 'C' || k === 'с' || k === 'С') && status === 'working') return 'coffee';
  return null;
}
