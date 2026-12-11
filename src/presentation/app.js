/**
 * Презентация: единственный слой, который трогает браузер.
 * Здесь только системная часть — она одинакова для любой игры студии:
 * точка входа, игровой цикл, пауза при сворачивании, разблокировка звука по жесту.
 * Конкретную механику добавляет студия задачами (см. src/domain/README.md).
 */
import { Audio } from '../infrastructure/webAudio.js';
import { createPlatformGateway } from '../infrastructure/platformGateway.js';

const GESTURES = ['pointerdown', 'touchstart', 'keydown'];

/**
 * Браузер и Яндекс Игры не дадут звук без жеста игрока.
 * Поднимаем AudioContext при первом касании и снимаем слушатели — один раз на игру.
 */
export function unlockAudio() {
  for (const g of GESTURES) window.removeEventListener(g, unlockAudio);
  try {
    Audio?.director?.init?.();
    Audio?.director?.resume?.();
    // первое касание — момент поднять музыку из архива: до него браузер звук не пускает
    Audio?.director?.loadMusic?.();
  } catch (e) {
    // без AudioContext игра обязана продолжать работать молча, а не падать
    console.warn('звук недоступен, игра продолжается без него:', e?.message ?? e);
  }
}

function startUnlock() {
  for (const g of GESTURES) window.addEventListener(g, unlockAudio, { once: true, passive: true });
}

/** Пауза, когда вкладка свёрнута: таймер не тикает в фоне, звук не играет. */
/**
 * Потеря и возврат вкладки. Колбэк вызывается один раз с флагом «спрятано» —
 * раньше он звался без аргумента, и игра не понимала, куда переключаться.
 */
export function watchVisibility(onState) {
  document.addEventListener('visibilitychange', () => {
    const hidden = !!document.hidden;
    if (hidden) Audio?.director?.suspend?.(); else Audio?.director?.resume?.();
    onState?.(hidden);
  });
}

/** Каркас игрового цикла: время и шаги. Механику подкладывает студия. */
export function createLoop(step, { maxStep = 0.05 } = {}) {
  let raf = 0;
  let last = 0;
  let running = false;
  let errors = 0;
  function frame(now) {
    if (!running) return;
    // план кадра ставим ДО шага: исключение в механике не должно гасить игру навсегда
    raf = requestAnimationFrame(frame);
    const dt = last ? Math.min((now - last) / 1000, maxStep) : 0;
    last = now;
    try {
      step(dt);
      errors = 0;
    } catch (e) {
      // ошибка одного кадра — не повод останавливать игру, но и молчать нельзя
      errors++;
      if (errors === 1 || errors % 60 === 0) console.error('ошибка в шаге цикла:', e);
      if (errors >= 120) { running = false; console.error('цикл остановлен: 120 ошибок подряд'); }
    }
  }
  return {
    start() { if (running) return; running = true; last = 0; raf = requestAnimationFrame(frame); },
    stop() { running = false; cancelAnimationFrame(raf); },
    get running() { return running; },
  };
}

/**
 * Точка входа: платформа, звук, цикл.
 * Платформа поднимается здесь и только здесь — иначе игра не знает, живой ли SDK,
 * и молча работает на моке без облачных сейвов.
 */
export async function boot(onReady) {
  startUnlock();
  const stage = document.getElementById('stage');

  const platform = createPlatformGateway();
  let lang = 'en';
  try {
    await platform.init();
    await platform.ready?.();       // ждём синхронизации игрока — до неё данных нет
    lang = platform.lang ?? lang;
  } catch (e) {
    console.warn('платформа не поднялась, игра продолжает на моке:', e?.message ?? e);
  }

  console.info('Каркас игры запущен. Механику добавляет студия задачами.');
  return { stage, platform, lang, onReady };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}
