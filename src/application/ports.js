/**
 * Приложение: порты. Контракты внешних зависимостей домена.
 * Реализации живут в infrastructure/, в тестах подставляются фейками.
 *
 * Renderer   — рисует кадр по снимку домена: draw(snapshot, events)
 * Audio      — озвучивает события: play(event), music(state), setMuted(v), suspend(), resume()
 * Platform   — платформа площадку GamePush: init(), save(data), load(keys), gameplayStart/Stop(),
 *                           interstitial(), rewarded(), requestReview(), onVisibility(fn), isMock
 * Clock      — время и случайность: now(), random() (в тестах — детерминированные)
 */
export const PORT_NAMES = Object.freeze(['renderer', 'audio', 'platform', 'clock']);

/** Проверка, что зависимость выглядит как нужный порт: понятная ошибка вместо падения в проде. */
export function requirePort(name, impl) {
  const required = {
    renderer: ['draw'],
    audio: ['play', 'music'],
    platform: ['init', 'save', 'load', 'gameplayStart', 'gameplayStop', 'interstitial', 'rewarded'],
    clock: ['now'],
  }[name];
  if (!required) throw new Error(`Неизвестный порт: ${name}`);
  if (!impl) throw new Error(`Порт ${name} не подключён`);
  const missing = required.filter((m) => typeof impl[m] !== 'function');
  if (missing.length) throw new Error(`Порт ${name} не реализует: ${missing.join(', ')}`);
  return impl;
}
