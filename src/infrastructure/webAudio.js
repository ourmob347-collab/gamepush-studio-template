/**
 * Звуковой режиссёр: процедурный звук на WebAudio, без внешних файлов.
 * Публичный API: Audio.director.init() / .play(event) / .music(state) / .setMuted(bool) / .suspend() / .resume()
 * Звук поднимается только после первого касания игрока.
 * Мелодию и моод-слой задаёт чистый модуль music.js: здесь только озвучка готовых нот.
 */
import { menuStep, playStep, moodFor, stepSeconds, MENU_LENGTH } from '../domain/music.js';
import { TRACKS, CLIPS, trackFor, moodShape, loadTracks } from './audioFiles.js';
class Director {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.state = 'menu';
    this.voices = 0;
    this.maxVoices = 12;
    this.musicTimer = 0;
    this.musicStep = 0;
    this.mood = null;
    this.buffers = {};          // загруженная музыка из архива игры
    this.clips = {};            // звуки-клипы (голос)
    this.clipAt = 0;            // когда клип играли в последний раз
    this.track = null;          // что играет сейчас
    this.node = null;           // источник петли
    this.filter = null;
  }

  init() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;                       // нет WebAudio — игра продолжает работать без звука
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(this.ctx.destination);
    return this.ctx;
  }

  get ready() { return !!this.ctx && (this.ctx.state === 'running' || this.ctx.state === 'suspended'); }

  /**
   * Разблокировка звука: iOS и Android не пустят звук, пока контекст не поднят
   * внутри жеста игрока. Тут же играем беззвучный буфер — так контекст «оживает»
   * на iPhone, где одного resume() иногда мало.
   */
  async unlock() {
    if (!this.ctx) this.init();
    if (!this.ctx) return false;
    try {
      if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') await this.ctx.resume();
      if (this.ctx.state === 'running' && !this._unlocked) {
        const buf = this.ctx.createBuffer(1, 1, this.ctx.sampleRate || 44100);
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.connect(this.master);
        src.start();
        this._unlocked = true;
      }
    } catch { /* звук поднимется при следующем касании */ }
    return this.ctx.state === 'running';
  }

  setMuted(v) {
    this.muted = !!v;
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.5, this.ctx.currentTime, 0.02);
  }

  /** Подхватить музыкальные файлы: вызывается один раз после первого касания. */
  async loadMusic(baseUrl = '') {
    if (!this.ctx) this.init();
    if (!this.ctx) return {};
    const [music, clips] = await Promise.all([
      loadTracks(this.ctx, TRACKS.map((t) => ({ ...t, url: baseUrl + t.url }))),
      loadTracks(this.ctx, CLIPS.map((t) => ({ ...t, url: baseUrl + t.url }))),
    ]);
    this.buffers = music;
    this.clips = clips;
    return { ...music, ...clips };
  }

  /** Петля из загруженного трека: смена темпа и фильтра задаёт настроение. */
  playLoop(id, level) {
    const buffer = this.buffers[id];
    if (!buffer || !this.ready) return false;
    if (this.track === id && this.node) {
      const shape = moodShape(level);
      this.node.playbackRate.setTargetAtTime(shape.rate, this.ctx.currentTime, 0.4);
      if (this.filter) this.filter.frequency.setTargetAtTime(shape.cutoff, this.ctx.currentTime, 0.5);
      return true;
    }
    this.stopLoop();
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const shape = moodShape(level);
    src.playbackRate.value = shape.rate;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = shape.cutoff;
    const gain = this.ctx.createGain();
    gain.gain.value = shape.gain;
    src.connect(filter).connect(gain).connect(this.master);
    src.start();
    this.node = src;
    this.filter = filter;
    this.track = id;
    return true;
  }

  /**
   * Одноразовый клип: живой голос злится вместо синтезированного писка.
   * Не чаще раза в полторы секунды и только если клип загружен.
   */
  playClip(id) {
    const buffer = this.clips?.[id];
    if (!buffer || !this.ready) return false;
    if (this.ctx.currentTime - this.clipAt < 1.5) return false;
    this.clipAt = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.85;
    src.connect(gain).connect(this.master);
    src.start();
    return true;
  }

  stopLoop() {
    if (!this.node) return;
    try { this.node.stop(); } catch { /* уже остановлен */ }
    try { this.node.disconnect(); } catch { /* */ }
    this.node = null;
    this.filter = null;
    this.track = null;
  }

  /**
   * Пауза звука: гасим не только контекст, но и саму петлю музыки.
   * На мобильных браузеры не всегда останавливают контекст по visibilitychange,
   * а музыка при этом продолжает играть — поэтому источник останавливаем явно.
   */
  suspend() {
    this.wasPlaying = !!this.node;
    this.clipAt = 0;
    this.stopLoop();
    if (this.ctx && this.ctx.state !== 'suspended') this.ctx.suspend?.().catch?.(() => {});
  }

  resume() {
    if (this.ctx && this.ctx.state !== 'running') this.ctx.resume?.().catch?.(() => {});
  }

  /** Одиночный тон с огибающей. */
  tone({ freq = 440, type = 'sine', dur = 0.16, gain = 0.5, slide = 0, delay = 0 }) {
    if (!this.ready || this.voices >= this.maxVoices) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.master);
    this.voices++;
    osc.onended = () => { this.voices--; try { osc.disconnect(); g.disconnect(); } catch { /* */ } };
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  noise({ dur = 0.18, gain = 0.25, hp = 800, lp = 0 }) {
    if (!this.ready || this.voices >= this.maxVoices) return;
    const t0 = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const f = this.ctx.createBiquadFilter();
    f.type = lp ? 'lowpass' : 'highpass';
    f.frequency.value = lp || hp;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(f).connect(g).connect(this.master);
    this.voices++;
    src.onended = () => { this.voices--; try { src.disconnect(); } catch { /* */ } };
    src.start(t0);
  }

  /** Событийные звуки. Вызывает игровой код: play('tap'), play('combo', {combo: 5}) */
  play(event, data = {}) {
    // если контекст уснул (сворачивание, звонок), первое событие его поднимает
    if (this.ctx && this.ctx.state !== 'running') this.unlock();
    // «ASMR ПВЗ»: у каждого действия свой характерный звук, игрок слышит, что сделал
    if (ACTION_SFX[event]) { ACTION_SFX[event].call(this, data); return; }
    switch (event) {
      case 'tap':     this.tone({ freq: 520 + Math.min(data.combo ?? 0, 12) * 45, type: 'triangle', dur: 0.11, gain: 0.42, slide: 180 }); break;
      case 'miss':    this.tone({ freq: 150, type: 'sawtooth', dur: 0.22, gain: 0.3, slide: -70 }); this.noise({ dur: 0.12, gain: 0.12, hp: 400 }); break;
      case 'angry':   this.tone({ freq: 220, type: 'square', dur: 0.16, gain: 0.24, slide: -110 }); this.noise({ dur: 0.2, gain: 0.14, hp: 300 }); break;
      // возмущение: клиент ворчит, пока терпение тает — два внизходящих рывка
      case 'grumble':
        this.tone({ freq: 150, type: 'sawtooth', dur: 0.12, gain: 0.16, slide: -50 });
        this.tone({ freq: 120, type: 'sawtooth', dur: 0.16, gain: 0.14, slide: -40, delay: 0.16 });
        this.noise({ dur: 0.18, gain: 0.07, lp: 500 });
        break;
      // довольство: клиентдоволен — восходящая кварта с блеском
      case 'cheer':
        this.tone({ freq: 784, type: 'sine', dur: 0.12, gain: 0.18 });
        this.tone({ freq: 1046, type: 'sine', dur: 0.16, gain: 0.14, delay: 0.08 });
        break;
      case 'chaos':   this.tone({ freq: 300, type: 'sawtooth', dur: 0.2, gain: 0.26, slide: 260 }); this.tone({ freq: 600, type: 'square', dur: 0.14, gain: 0.16, delay: 0.12 }); break;
      case 'combo':   this.tone({ freq: 660, type: 'sine', dur: 0.1, gain: 0.3 }); this.tone({ freq: 990, type: 'sine', dur: 0.12, gain: 0.26, delay: 0.07 }); break;
      case 'ui':      this.tone({ freq: 300, type: 'square', dur: 0.06, gain: 0.18 }); break;
      case 'start':   [330, 440, 550].forEach((f, i) => this.tone({ freq: f, type: 'triangle', dur: 0.16, gain: 0.3, delay: i * 0.08 })); break;
      case 'gameover':[440, 330, 220].forEach((f, i) => this.tone({ freq: f, type: 'sine', dur: 0.3, gain: 0.32, delay: i * 0.13 })); break;
      case 'reward':  [523, 659, 784, 1046].forEach((f, i) => this.tone({ freq: f, type: 'sine', dur: 0.18, gain: 0.28, delay: i * 0.07 })); break;
      default: break;
    }
  }

  /**
   * Музыка: мелодия меню и моод-слой смены. Ноты приходят из music.js,
   * поэтому звук воспроизводим и проверяем тестом.
   */
  music(state, data = {}) {
    this.state = state;
    // настроение — это данные, а не звук: считаем его и до первого касания игрока
    const mood = moodFor({
      combo: data.combo ?? 0,
      reputation: data.reputation,
      reputationMax: data.reputationMax,
      chaos: data.chaos,
      timeLeft: data.timeLeft,
      total: data.total,
    });
    this.mood = mood;
    if (!this.ready) return;
    // музыка из архива — основной путь; процедурный звук остаётся запасным
    if (Object.keys(this.buffers).length) {
      const want = trackFor(mood.level, state === 'play');
      this.playLoop(want, mood.level);
      return;
    }
    if (state === 'menu') {
      const due = 0.42;
      if (this.ctx.currentTime - this.musicTimer < due) return;
      this.musicTimer = this.ctx.currentTime;
      const step = menuStep(this.musicStep);
      this.musicStep = (this.musicStep + 1) % MENU_LENGTH;
      if (!step) return;
      this.tone(step.bass);
      if (step.lead) this.tone(step.lead);
      return;
    }

    // в смене решение о звуке принимает настроение, а не случайность
    const due = stepSeconds(mood);
    if (this.ctx.currentTime - this.musicTimer < due) return;
    this.musicTimer = this.ctx.currentTime;
    for (const v of playStep(mood, this.musicStep, data.combo ?? 0)) this.tone(v);
    this.musicStep = (this.musicStep + 1) % 8;
  }

  /** Что сейчас звучит: нужно точке входа, чтобы не дёргать музыку дважды за кадр. */
  get moodLabel() { return this.mood?.label ?? null; }

}

/**
 * Звуки действий: сканер, скотч, касса, возврат. Вынесено отдельно, чтобы игровой код
 * звал одно имя события, а характер звучания жил в одном месте.
 */
const ACTION_SFX = {
  alarm() {
    this.tone({ freq: 660, type: 'square', dur: 0.16, gain: 0.22 });
    this.tone({ freq: 440, type: 'square', dur: 0.22, gain: 0.2, delay: 0.18 });
  },
  scan(d) {
    this.tone({ freq: 1900 + Math.min(d.combo ?? 0, 20) * 30, type: 'square', dur: 0.045, gain: 0.2 });
    this.tone({ freq: 2400, type: 'square', dur: 0.03, gain: 0.12, delay: 0.06 });
  },
  pack() {
    this.noise({ dur: 0.16, gain: 0.18, hp: 1800 });
    this.tone({ freq: 160, type: 'sine', dur: 0.1, gain: 0.22, slide: -40 });
  },
  cash() {
    this.tone({ freq: 1568, type: 'sine', dur: 0.13, gain: 0.24 });
    this.tone({ freq: 2093, type: 'sine', dur: 0.16, gain: 0.2, delay: 0.07 });
    this.noise({ dur: 0.05, gain: 0.08, hp: 3000 });
  },
  'return'(d) {
    this.tone({ freq: 420, type: 'sawtooth', dur: 0.2, gain: 0.2, slide: -220 });
    this.noise({ dur: 0.14, gain: 0.1, lp: 1200 });
  },
};

/** Имена событий, которые звуковой слой умеет озвучить: карта из main.js сверяется с ними тестом. */
export const SOUND_EVENTS = Object.freeze([
  ...Object.keys(ACTION_SFX),
  'tap', 'miss', 'combo', 'ui', 'start', 'gameover', 'reward', 'alarm',
  'step', 'angry', 'overflow', 'chaos', 'repair', 'grumble', 'cheer',
]);

export function createAudio() { return new Director(); }
export const Audio = { director: new Director() };
