/**
 * Автоопределение языка по требованию площадки (пункт 2.14 Требований к игре):
 * код языка приходит из адаптера платформы (`environment.i18n.lang`) и применяется
 * при запуске, а не в процессе игры. Порядок приоритетов:
 *
 *   1. язык площадки (SDK) — источник истины для Яндекса;
 *   2. выбор игрока из прошлых запусков (он осознаннее автоматики);
 *   3. язык браузера;
 *   4. резервный — английский.
 *
 * Чистый модуль: ни браузера, ни SDK. Проверен тестом.
 */
import { LANGS, DEFAULT_LANG } from './locales.js';

/** Языки, которые игра умеет. Всё остальное — резервный английский. */
export const SUPPORTED = Object.freeze(['ru', 'en']);

/**
 * Привести код языка к поддерживаемому: 'ru-RU' → 'ru', 'de' → 'en', мусор → резерв.
 * По документации: «если язык пользователя не поддержан в игре, ориентируйтесь
 * на резервный набор языков».
 */
export function normalizeLang(code) {
  const raw = String(code ?? '').toLowerCase().slice(0, 2);
  return SUPPORTED.includes(raw) ? raw : DEFAULT_LANG === 'ru' ? 'en' : DEFAULT_LANG;
}

/**
 * Какой язык играть.
 * @param {{platform?: string, saved?: string|null, browser?: string}} sources
 * @returns {'ru'|'en'}
 */
export function pickLanguage(sources = {}) {
  const platform = normalizeLang(sources.platform);
  if (sources.platform) return platform;          // язык площадки важнее всего остального
  if (sources.saved) return normalizeLang(sources.saved);
  if (sources.browser) return normalizeLang(sources.browser);
  return LANGS.includes(DEFAULT_LANG) ? DEFAULT_LANG : SUPPORTED[0];
}

/** Язык, который вернул адаптер платформы: `environment.i18n.lang` или null. */
export function platformLang(sdk) {
  return sdk?.environment?.i18n?.lang ?? sdk?.settings?.lang ?? null;
}
