// Языки игры. Русский и английский — минимальный набор для площадок.
// Чистый модуль без браузера: словарь и выбор языка проверяются тестом.

export const LANGS = Object.freeze(['ru', 'en']);
export const DEFAULT_LANG = 'ru';

/**
 * Строки, которые живут в виде: кнопки, подписи, экраны.
 * Каркас намеренно пуст: строки добавляет студия под конкретную игру.
 * Правило текстов: без точки с запятой, без CJK, без undefined/null/NaN/%s.
 */
export const UI = Object.freeze({
  'title': { ru: 'КАРКАС', en: 'FRAMEWORK' },
  'start': { ru: 'Начать', en: 'Start' },
  'restart': { ru: 'Заново', en: 'Again' },
  'muted': { ru: 'Звук выключен', en: 'Sound off' },
  'sound': { ru: 'Звук', en: 'Sound' },
  'lang': { ru: 'Язык', en: 'Language' },
});

