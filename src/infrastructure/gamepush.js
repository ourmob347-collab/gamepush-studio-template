import {createSaveQueue} from './saveQueue.js';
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

let queue, owner, boundPlayer, unbind, offline;
function playerKey() {
  const id=gp.player.id ?? gp.player.data?.id;
  return storageKey+'.pending.'+(id==null?'guest':'id-'+encodeURIComponent(id));
}
function cloud() {
  const key=playerKey();
  if (queue && owner===key && boundPlayer===gp.player) return queue;
  queue?.stop();
  owner=key;
  const player=boundPlayer=gp.player;
  let storage;
  try { storage=globalThis.localStorage; } catch { /* private mode */ }
  const active=()=>player===gp.player && key===playerKey();
  queue=createSaveQueue({key,profile:player.data,storage,active,
    async send(fields) {
      const result=player.set(fields);
      if ((result?.then ? await result : result)===false || !active()) return false;
      return player.sync();
    },
  });
  return queue;
}
function watchSaves() {
  unbind?.();
  queue?.stop();
  queue=null;
  offline=null;
  if (gp.__mock || typeof window==='undefined') return;
  const flush=()=>queue?.flush();
  const hide=()=>{ if (globalThis.document?.hidden) flush(); };
  globalThis.document?.addEventListener?.('visibilitychange',hide);
  window.addEventListener?.('pagehide',flush);
  window.addEventListener?.('online',flush);
  unbind=()=>{
    globalThis.document?.removeEventListener?.('visibilitychange',hide);
    window.removeEventListener?.('pagehide',flush);
    window.removeEventListener?.('online',flush);
  };
}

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
    watchSaves();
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

  // Local checkpoint now. Cloud writes are batched by the adapter.
  async save(data) {
    if (gp?.player && !gp.__mock && !offline) {
      // Keep the legacy local snapshot for starts where the SDK is absent.
      // Only the account-scoped patch is eligible for cloud replay.
      if (cloud().stage(data)) saveLocal(storageKey+'.fallback',data);
      return;
    }
    const snapshot=structuredClone(data);
    if (gp?.__mock) gp.player.set(snapshot);
    else Object.assign(offline??={},snapshot);
    saveLocal(storageKey+'.fallback',offline??gp.player.data);
  },

  async load(keys) {
    let data;
    try {
      await gp?.player?.ready;
      if (gp?.player?.data && typeof gp.player.data==='object') {
        data=gp.__mock ? gp.player.data : cloud().read();
      }
    } catch { /* SDK unavailable. Never replay unscoped local data into a profile. */ }
    if (!data) data=offline??=loadLocal(storageKey+'.fallback',loadLocal(storageKey,{}));
    if (Array.isArray(keys) && keys.length) {
      return structuredClone(Object.fromEntries(keys.filter(k=>Object.hasOwn(data,k)).map(k=>[k,data[k]])));
    }
    return structuredClone(data);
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
