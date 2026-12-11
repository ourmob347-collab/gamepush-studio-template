/**
 * Загрузчик музыки: тянет mp3 из архива игры и кладёт в WebAudio-буферы.
 * Единственное место, где игра знает про файлы звука. Если что-то не загрузилось —
 * игра не молчит: звуковой режиссёр откатывается на процедурный звук.
 */

/** Что играем и когда. Порядок важен: сначала то, что слышно раньше. */
export const TRACKS = Object.freeze([
  { id: 'menu', url: 'assets/audio/menu.mp3', when: 'menu' },
  { id: 'gameplay', url: 'assets/audio/gameplay.mp3', when: 'play' },
  { id: 'tense', url: 'assets/audio/tense.mp3', when: 'tense' },
]);

/** Звуки-клипы: живой голос вместо синтезированного писка. */
export const CLIPS = Object.freeze([
  { id: 'angry', url: 'assets/sfx/angry.mp3' },
]);

/** Бюджет ассетов: тест не даст накатить музыку, которая раскормит архив. */
export const AUDIO_BUDGET_BYTES = 700 * 1024;

/**
 * Какой трек играть. Настроение 0–2 — спокойный геймплей, 3+ — напряжённый.
 * Чистая функция: проверка не требует браузера.
 */
export function trackFor(level, playing) {
  if (!playing) return 'menu';
  return level >= 3 ? 'tense' : 'gameplay';
}

/** Скорость и фильтр по настроению: tension без новых файлов. */
export function moodShape(level) {
  const l = Math.max(0, Math.min(4, Number(level) || 0));
  return {
    rate: Number((0.94 + l * 0.05).toFixed(3)),
    cutoff: 900 + l * 900,
    gain: l >= 3 ? 0.5 : 0.62,
  };
}

/**
 * Загрузить треки. Возвращает { id: AudioBuffer }. Ошибки глотает:
 * нет сети, нет файла, нет WebAudio — значит просто не будет этой музыки.
 */
export async function loadTracks(ctx, urls = TRACKS) {
  const buffers = {};
  await Promise.all(urls.map(async ({ id, url }) => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) return;
      const bytes = await res.arrayBuffer();
      buffers[id] = await ctx.decodeAudioData(bytes);
    } catch { /* тише: будет процедурный звук */ }
  }));
  return buffers;
}
