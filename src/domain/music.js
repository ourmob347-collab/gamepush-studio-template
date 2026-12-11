// Музыка игры: мелодия меню и моод-слой геймплея. Чистый модуль без браузера —
// ни случайных чисел, ни звука: только расчёт нот. По состоянию смены возвращает ноты,
// а звуковой режиссёр только их озвучивает. Так музыку можно проверить тестом.

/** Полутоны от тоники: мажорная пентатоника (спокойно) и фригийский лад (нервно). */
const SCALES = Object.freeze({
  calm: Object.freeze([0, 2, 4, 7, 9, 12, 14, 16]),      // мажорная пентатоника
  work: Object.freeze([0, 2, 4, 5, 7, 9, 11, 12]),       // миксолидийский наклон
  tense: Object.freeze([0, 1, 4, 5, 7, 8, 11, 12]),      // фригийский: малая секунда даёт nerv
});

/** Настроения по порядку: от «смена идёт» до «всё горит». */
export const MOODS = Object.freeze([
  { level: 0, id: 'calm', label: 'Спокойная смена', scale: 'calm', tempo: 96, base: 110 },
  { level: 1, id: 'work', label: 'В деле', scale: 'work', tempo: 112, base: 110 },
  { level: 2, id: 'rush', label: 'Разгон', scale: 'work', tempo: 128, base: 116 },
  { level: 3, id: 'edge', label: 'На пределе', scale: 'tense', tempo: 142, base: 104 },
  { level: 4, id: 'chaos', label: 'Полный хаос', scale: 'tense', tempo: 158, base: 98 },
]);

const BASE_HZ = 440;

/** Полутоны → герцы относительно A4. */
export function semiToHz(semitones, root = BASE_HZ) {
  return root * Math.pow(2, semitones / 12);
}

/**
 * Настроение смены: чем больше комбо, меньше репутация и ближе хаос, тем злее звук.
 * @param {{combo?:number, reputation?:number, reputationMax?:number, chaos?:boolean, timeLeft?:number, total?:number}} s
 */
export function moodFor(s = {}) {
  const combo = Number(s.combo ?? 0);
  const repMax = Number(s.reputationMax ?? 1) || 1;
  // пока состояние неизвестно (меню, экран итога) считаем репутацию полной:
  // иначе меню получает «разогнанное» настроение
  const rep = s.reputation === undefined || s.reputation === null ? 1 : Number(s.reputation) / repMax;
  const total = Number(s.total ?? 90) || 90;
  const left = Number(s.timeLeft ?? total) / total;
  const comboTier = combo >= 35 ? 1 : combo >= 22 ? 0.8 : combo >= 12 ? 0.6 : combo >= 5 ? 0.35 : 0;
  const tension =
    comboTier * 0.4 +
    (1 - Math.max(0, Math.min(1, rep))) * 0.45 +
    (s.chaos ? 0.3 : 0) +
    (left < 0.18 ? 0.2 : 0) +
    (combo === 0 && s.combo !== undefined ? 0.1 : 0);
  const level = Math.max(0, Math.min(MOODS.length - 1, Math.floor(tension * 5)));
  const mood = MOODS[level];
  return { level, ...mood, tension: Number(tension.toFixed(3)) };
}

/** Мелодия меню: восемь тактов-долей, зацикленные. Возвращает ноты или null (пауза). */
export function menuStep(index) {
  const i = ((index % MENU_LENGTH) + MENU_LENGTH) % MENU_LENGTH;
  const cell = MENU[i];
  if (!cell) return null;
  const root = 220;                                        // A3: не давит на уши в меню
  return {
    bass: { freq: semiToHz(cell.bass, root / 2), type: 'sine', dur: 0.5, gain: 0.14 },
    lead: cell.lead === null ? null : { freq: semiToHz(cell.lead + 12, root), type: 'triangle', dur: 0.34, gain: 0.1 },
  };
}

/** Восемь шагов мелодии меню: бас и линия. */
const MENU = Object.freeze([
  { bass: 0, lead: 7 }, { bass: 0, lead: null }, { bass: 4, lead: 9 }, { bass: 4, lead: null },
  { bass: 7, lead: 12 }, { bass: 7, lead: 9 }, { bass: 5, lead: 7 }, { bass: 0, lead: null },
]);
export const MENU_LENGTH = MENU.length;

/**
 * Шаг моод-слоя: что звучит на этой доле. Никакой случайности — только порядок шага,
 * настроение и текущее комбо. Возвращает массив голосов.
 */
export function playStep(mood, index, combo = 0) {
  const scale = SCALES[mood.scale] ?? SCALES.calm;
  const step = ((index % 8) + 8) % 8;
  const voices = [];
  const root = mood.base;

  // бас: на каждую долю, в злых настроениях — ниже и короче
  voices.push({
    freq: semiToHz(scale[step % 3 === 0 ? 0 : 2], root),
    type: mood.level >= 3 ? 'square' : 'sine',
    dur: mood.level >= 3 ? 0.14 : 0.22,
    gain: 0.16,
  });

  // линия: плотнее и выше, чем спокойнее настроение не обязано быть — но комбо её поднимает
  if (step % 2 === 0 || mood.level >= 2) {
    const note = scale[(step + Math.min(4, Math.floor(combo / 8))) % scale.length];
    voices.push({ freq: semiToHz(note + 12, root), type: 'triangle', dur: 0.12, gain: 0.07 + 0.02 * mood.level });
  }

  // нервозный слой: малая секунда и тритель — только на «на пределе» и «полный хаос»
  if (mood.level >= 3 && step % 4 === 2) {
    voices.push({ freq: semiToHz(scale[1], root * 2), type: 'sawtooth', dur: 0.08, gain: 0.05 });
  }

  // довольство: на каждом пятом шаге при высоком комбо — светлая кварта вверх
  if (combo >= 12 && step % 5 === 4) {
    voices.push({ freq: semiToHz(scale[4] + 19, root * 2), type: 'sine', dur: 0.16, gain: 0.06 });
  }

  return voices;
}

/** Скорость шага в секундах: чем нервнее настроение, тем чаще пульс. */
export function stepSeconds(mood) {
  return 60 / mood.tempo / 2;
}
