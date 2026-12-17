/**
 * Инфраструктура: адаптер GamePush SDK.
 *
 * GamePush инициализируется сам — по сниппету в index.html с projectId и publicToken.
 * Когда SDK готов, он зовёт window.onGPInit(gp). Мы этот вызов перехватываем и
 * отдаём экземпляр наружу. До этого момента (или если сниппет не доехал) адаптер
 * работает на моке: игра обязана запускаться даже без сети и без панели GamePush.
 *
 * Устройством не занимаемся: только адаптер. Знаний о браузеру здесь быть не может
 * кроме тех трёх строк, что касаются window и document — это край слоя.
 */

const LOAD_TIMEOUT = 8000;

/**
 * Пауза между полноэкранными роликами. Модерация возвратит игру за слишком
 * частый показ: требование площадок — не чаще раза в три минуты.
 */
const INTERSTITIAL_GAP_MS = 180_000;
let lastInterstitial = 0;

let gp = null;          // живой экземпляр SDK, null — мок
let storageKey = 'game';

/** Мок: все методы есть, реклама не показывается, данные живут в памяти. */
function mockSdk() {
  const saved = loadLocal(storageKey + '.fallback', loadLocal(storageKey, {}));
  const memory = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  return {
    __mock: true,
    player: {
      ready: Promise.resolve(),
      async set(fields) { Object.assign(memory, fields); },
      async sync() { return memory; },
      get data() { return { ...memory }; },
    },
    ads: {
      async showPreloader() {},
      async showSticky() {},
      async showFullscreenAdv() { return false; },
      async showRewardAdv() { return false; },
    },
    isMock: true,
  };
}

function loadLocal(key, def) {
  try { return JSON.parse(localStorage.getItem(key)) ?? def; } catch { return def; }
}
function saveLocal(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* приватный режим */ }
}

export function setStorageKey(key) { if (key) storageKey = String(key) + '.save'; }

/** Ожидание, пока SDK позовёт onGPInit. Не бросает по таймауту. */
function waitForSdk() {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') return resolve(null);
    const existing = window.__gamePushInstance ?? window.gamePush;
    if (existing) return resolve(existing);
    let done = false;
    const finish = (value) => { if (!done) { done = true; clearTimeout(timer); resolve(value); } };
    const timer = setTimeout(() => finish(null), LOAD_TIMEOUT);
    window.onGPInit = (instance) => { window.__gamePushInstance = instance; finish(instance); };
    // SDK может уже прийти до нашей подписи
    if (window.gamePush) finish(window.gamePush);
  });
}

export const GamePush = {
  isMock: true,
  lang: 'en',

  /** Инициализация. Никогда не бросает. */
  async init() {
    const forcedMock = typeof location !== 'undefined' &&
      new URLSearchParams(location.search).get('mock') === '1';
    if (forcedMock) gp = null;
    else {
      try {
        gp = await waitForSdk();
      } catch {
        gp = null;
      }
    }
    this.isMock = !gp;
    if (!gp) gp = mockSdk();
    try {
      // язык площадки GamePush отдаёт в gp.data; иначе берём из браузера
      this.lang = gp?.player?.data?.lang || gp?.env?.lang ||
        (typeof navigator !== 'undefined' ? navigator.language?.slice(0, 2) : 'en') || 'en';
    } catch { this.lang = 'en'; }
    return gp;
  },

  /**
   * Сигнал площадке «графика готова» и ожидание синхронизации игрока.
   * GamePush отдаёт промис gp.player.ready: пока он не разрешён, данных игрока нет.
   */
  async ready() {
    try { await gp?.player?.ready; } catch { /* */ }
    this.isMock = !!gp?.__mock;
  },

  /** Явное ожидание синхронизации перед первым чтением прогресса. */
  async waitPlayer() {
    try { await gp?.player?.ready; } catch { /* */ }
  },

  endLoading() {
    try { gp?.ads?.hidePreloader?.(); } catch { /* */ }
  },

  /** Смена состояния игры для статистики площадки. */
  gameplayStart() { try { gp?.gameplay?.start?.(); } catch { /* */ } },
  gameplayStop() { try { gp?.gameplay?.stop?.(); } catch { /* */ } },

  /* ---------- сохранение: облако, иначе локально ---------- */
  /**
   * Запись в облако: gp.player.set задаёт поля, gp.player.sync подтверждает изменение.
   * Без sync данные останутся только в памяти SDK — это главная ошибка новичков,
   * поэтому вызов стоит отдельной строкой, а не «заодно».
   */
  async save(data) {
    try {
      await gp?.player?.set?.(data);
      await gp?.player?.sync?.();      // player.sync — обязательное подтверждение записи
    } catch { /* */ }
    saveLocal(storageKey + '.fallback', gp?.__mock ? gp.player.data : data);
  },

  async load(keys) {
    try {
      await gp?.player?.ready;   // ждём player.ready, иначе данных ещё нет
      const d = gp?.player?.data;
      // Пустой объект — это «профиль есть, но он пуст», а не «сейва нет»:
      // у mới зарегистрированного игрока облако отвечает {} и уходить в
      // localStorage из-за этого зря. Отличаем «SDK ответил» от «SDK не ответил».
      if (d && typeof d === 'object') {
        // отдаём только запрошенные поля, если список передан
        if (Array.isArray(keys) && keys.length) {
          const out = {};
          for (const k of keys) if (k in d) out[k] = d[k];
          return out;
        }
        return { ...d };
      }
    } catch { /* */ }
    return loadLocal(storageKey + '.fallback', loadLocal(storageKey, {}));
  },

  /* ---------- реклама ---------- */
  /** Можно ли сейчас показывать полноэкранный ролик. */
  interstitialAllowed() {
    return Date.now() - lastInterstitial > INTERSTITIAL_GAP_MS;
  },

  /** Скрыть кнопку, если реклама недоступна или её недавно показывали. */
  rewardedCapReached() { return !this.interstitialAllowed(); },

  /**
   * Полноэкранная реклама. Частоту держим сами: площадка не обязана это делать,
   * а возврат модерации за частый показ — самая обидная причина потерять игру.
   */
  async showInterstitial() {
    if (this.isMock || !this.interstitialAllowed() || typeof gp?.ads?.showFullscreenAdv !== 'function') return false;
    lastInterstitial = Date.now();
    try {
      await this.gameplayStop();
      const shown = await gp.ads.showFullscreenAdv();
      return shown === true;
    } catch {
      return false;
    } finally {
      this.gameplayStart();
    }
  },

  /**
   * Реклама за вознаграждение: true — награда заслужена.
   * В моке награда НЕ выдаётся: если бы мокованная реклама считалась просмотренной,
   * разработчик проверял бы игру на обмане и не заметил, что реальной рекламы нет.
   * Чтобы пройти путь «получил награду» в отладке, используйте ?mock=1&mockreward=1.
   */
  rewardMode() {
    if (this.isMock) {
      if (typeof location === 'undefined') return null;
      const query = new URLSearchParams(location.search);
      return query.get('mock') === '1' && query.get('mockreward') === '1' ? 'test' : null;
    }
    const ads = gp?.ads;
    if (ads?.isRewardedVideoAvailable === false) return null;
    return typeof ads?.showRewardedVideo === 'function' || typeof ads?.showRewardAdv === 'function' ? 'live' : null;
  },

  async showRewarded() {
    const mode = this.rewardMode();
    if (mode !== 'live') return mode === 'test';
    try {
      await this.gameplayStop();
      const ads = gp.ads;
      const result = typeof ads.showRewardedVideo === 'function'
        ? await ads.showRewardedVideo() : await ads.showRewardAdv();
      return result === true || result?.rewarded === true;
    } catch {
      return false;
    } finally {
      this.gameplayStart();
    }
  },

  /** Липкий баннер: показываем один раз при старте. */
  showSticky() { try { gp?.ads?.showSticky?.(); } catch { /* */ } },

  onVisibility(fn) {
    if (typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', () => fn(document.visibilityState === 'visible'));
    window.addEventListener('blur', () => fn(false));
    window.addEventListener('focus', () => fn(true));
  },
};


/** Совместимость: шлюз может позвать адаптер工厂-функцией. */
export const createGamePush = () => GamePush;
