#!/usr/bin/env node
/**
 * Премодерационная проверка игры перед отправкой на площадку GamePush.
 * Exit code 1 при любой ошибке — на этом стоит гейт слияния MR.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

/** Тесты игры: node --test принимает список файлов. */
function globTests() {
  const dir = path.join(GAME_DIR, 'tests');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.test.mjs')).map((f) => path.join('tests', f));
}

const GAME_DIR = path.resolve(import.meta.dirname, '..');
const NAME = path.basename(GAME_DIR);
const meta = JSON.parse(fs.readFileSync(path.join(GAME_DIR, 'game.json'), 'utf8'));

const errors = [];
const warnings = [];
const notes = [];
const ok = (m) => notes.push(m);
const warn = (m) => warnings.push(m);
const err = (m) => errors.push(m);

const files = [];
(function walk(dir, rel = '') {
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    if (d.name === '.git' || d.name === 'node_modules' || (!rel && d.name === 'dist')) continue;
    const full = path.join(dir, d.name);
    const r = rel ? `${rel}/${d.name}` : d.name;
    if (d.isDirectory()) walk(full, r);
    else files.push({ rel: r, size: fs.statSync(full).size });
  }
})(GAME_DIR);

const byRel = new Map(files.map((f) => [f.rel, f]));

const textOf = (rel) => {
  try { return fs.readFileSync(path.join(GAME_DIR, rel), 'utf8'); } catch { return ''; }
};

const srcFiles = files.filter((f) => f.rel.startsWith('src/'));
/** Код слоёв: README и прочие txt описывают правила и под проверку чистоты не попадают. */
const codeFiles = srcFiles.filter((f) => f.rel.endsWith('.js'));
/** Весь исходник игры одним текстом — для сквозных проверок. */
const allSrc = srcFiles.map((f) => textOf(f.rel)).join('\n');


/* 1. Точка входа и структура */
const entry = meta.entry ?? 'index.html';
if (!byRel.has(entry)) err(`нет точки входа ${entry}`);
const html = textOf(entry);
if (html && !/<canvas|<div/i.test(html)) warn('в index.html нет ни canvas, ни контейнера — проверь разметку');
if (html && !/viewport/i.test(html)) err('в index.html нет meta viewport — мобильная вёрстка сломается');
const lang = html.match(/<html\b[^>]*\blang=["']([^"']+)["']/i)?.[1]?.toLowerCase().split('-')[0];
if (html && (!lang || !Object.hasOwn(meta.i18n ?? {}, lang))) warn('язык html отсутствует или не указан в game.json');

/* 2. Никаких внешних ресурсов, кроме SDK */
const ALLOWED_HOSTS = ['gs.eponesh.com', 's3.gamepush.com', 's3-eu.gamepush.com', 'gamepush.com'];
const refs = [...html.matchAll(/(?:src|href)\s*=\s*"([^"]+)"/g)].map((m) => m[1]);
for (const r of refs) {
  if (/^(https?:)?\/\//.test(r)) {
    const host = new URL(r, 'https://x.ru').host;
    if (!ALLOWED_HOSTS.includes(host)) err(`внешний ресурс ${r} — домен вне белого списка GamePush, площадка вернёт игру`);
    else ok(`внешний ресурс разрешён: ${host}`);
  } else if (!r.startsWith('#') && !r.startsWith('data:')) {
    const clean = r.split('?')[0];
    if (!byRel.has(clean)) err(`битая ссылка ${r} в ${entry}`);
  }
}
for (const f of files) {
  if (f.rel.endsWith('.js') || f.rel.endsWith('.mjs')) {
    const src = textOf(f.rel);
    for (const m of src.matchAll(/import[^'"]*['"]([^'"]+)['"]/g)) {
      const spec = m[1];
      if (spec.startsWith('http')) err(`${f.rel}: внешний импорт ${spec}`);
      if (spec.startsWith('/') || spec.includes('node_modules')) err(`${f.rel}: недопустимый импорт ${spec}`);
    }
  }
}

/* 3. Запрещённые конструкции */
for (const f of files.filter((x) => x.rel.endsWith('.js') || x.rel.endsWith('.html'))) {
  const src = textOf(f.rel);
  if (/\beval\s*\(/.test(src)) err(`${f.rel}: eval запрещён`);
  if (/new\s+Function\s*\(/.test(src)) err(`${f.rel}: new Function запрещён`);
  if (/document\.write\s*\(/.test(src)) err(`${f.rel}: document.write запрещён`);
  if (/console\.(log|debug)\s*\(/.test(src)) warn(`${f.rel}: остался console.log`);
  if (/TODO|FIXME|XXX/.test(src)) warn(`${f.rel}: остались метки TODO/FIXME`);
}

/* 4. Платформа: SDK только через адаптер */
const adapterPath = 'src/infrastructure/gamepush.js';
if (!byRel.has(adapterPath)) err('нет адаптера SDK (' + adapterPath + ') — нельзя работать с платформой GamePush');
for (const f of files.filter((x) => x.rel.endsWith('.js') && !/yagsdk|sdk\.js$/i.test(x.rel))) {
  const src = textOf(f.rel);
  if (/YaGames|window\.YaGames/.test(src)) err(`${f.rel}: обращение к SDK в обход адаптера`);
}
const adapter = textOf(adapterPath);
if (adapter && !/showRewardedAdv|showFullscreenAdv/.test(adapter)) warn('адаптер не объявляет рекламу — проверь, нужна ли она в этой игре');
if (adapter && !/player\??\.(?:set|setData)(?:\?\.)?\s*\(/.test(adapter)) warn('адаптер не объявляет облачные сейвы');
if (adapter && !/player\?*\.sync/.test(adapter)) err('адаптер не зовёт gp.player.sync — без неё запись в облако не подтверждается');

/* 5. Звук: только после жеста пользователя */
const audioSrc = files.filter((f) => /audio/i.test(f.rel)).map((f) => textOf(f.rel)).join('\n');
const uiSrc = files.filter((f) => f.rel.startsWith('src/presentation/')).map((f) => textOf(f.rel)).join('\n');
if (audioSrc && !/pointerdown|click|touchstart|keydown|unlock/i.test(uiSrc + audioSrc)) {
  err('звук поднимается без ожидания жеста пользователя — браузер его заблокирует');
}
if (audioSrc && !/AudioContext/.test(audioSrc)) warn('в звуковом модуле нет AudioContext — проверь реализацию');
if (!/AudioContext|audio/i.test(allSrc)) warn('в игре нет звукового слоя');
const mainSrc = uiSrc;
if (mainSrc && !/suspend\??\.?\(\)|suspend/i.test(mainSrc) && /visibilitychange/.test(mainSrc)) warn('нет остановки звука при сворачивании');

/* 6. Сохранения: облако + локальный запасной путь */
if (!/\.save\(|platform\.save/.test(allSrc)) warn('игра не сохраняет прогресс — проверь, нужно ли это');

/* 7. Реклама и лимиты */
if (/showInterstitial|showRewarded/.test(mainSrc) && !/cooldown|COOLDOWN|interstitialAllowed/.test(adapter)) {
  warn('реклама показывается без видимого кулдауна — риск нарушения модерации');
}

/* 8. Вес архива */
const total = files.filter((f) => !/^(?:tools|docs|tests|stage)\//.test(f.rel) && !f.rel.startsWith('.')).reduce((a, f) => a + f.size, 0);
const mb = total / 1024 / 1024;
if (mb > (meta.limits?.archiveMbError ?? 20)) err(`вес игры ${mb.toFixed(2)} МБ превышает лимит`);
else if (mb > (meta.limits?.archiveMbWarn ?? 5)) warn(`вес игры ${mb.toFixed(2)} МБ —близко к лимита, следи за ассетами`);
else ok(`вес ${mb.toFixed(2)} МБ`);

/* 9. Локализация */
if (!meta.i18n?.ru) warn('в game.json не заполнен русский язык');
const ruText = files.filter((f) => f.rel.endsWith('.js')).some((f) => /[А-Яа-яЁё]/.test(textOf(f.rel)));
if (!ruText) warn('в коде нет русского текста — проверь локализацию интерфейса');

/* 10. Производительность и адаптивность */
if (!/requestAnimationFrame/.test(mainSrc)) err('нет requestAnimationFrame — игровой цикл не запущен');
if (!/resize/.test(allSrc)) warn('нет реакции на изменение размера окна');
if (/devicePixelRatio/.test(allSrc)) ok('учитывается devicePixelRatio');
if (!/Math\.min\([^)]*(dpr|devicePixelRatio)/.test(allSrc)) warn('devicePixelRatio не ограничен — на 3x экранах будет тормозить');

/* 11. Архитектура: слои DDD */
const LAYERS = {
  domain: { allowed: ['domain'], noDom: true },
  application: { allowed: ['domain', 'application'], noDom: true },
  infrastructure: { allowed: ['domain', 'application', 'infrastructure'], noDom: false },
  presentation: { allowed: ['domain', 'application', 'infrastructure', 'presentation'], noDom: false },
};
const DOM_MARKERS = [/\bdocument\b/, /\bwindow\b/, /localStorage/, /AudioContext/, /navigator\./, /requestAnimationFrame/];
const knownLayers = Object.keys(LAYERS);
const unknownLayers = new Set(srcFiles.map((f) => f.rel.split('/')[1]).filter((l) => l && !knownLayers.includes(l)));
for (const l of unknownLayers) err(`src/${l}: слой не описан в LAYERS check.mjs — добавь правила или переложи файлы`);
for (const f of codeFiles) {
  const layer = f.rel.split('/')[1];
  const rule = LAYERS[layer];
  if (!rule) continue;
  const src = textOf(f.rel);
  for (const m of src.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
    const spec = m[1];
    if (!spec.startsWith('.')) continue;
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(f.rel), spec));
    const targetLayer = target.split('/')[1];
    if (targetLayer && !rule.allowed.includes(targetLayer)) {
      err(`${f.rel}: слой ${layer} не может импортировать ${targetLayer} (${spec}) — нарушена зависимость слоёв`);
    }
  }
  if (rule.noDom) {
    for (const mark of DOM_MARKERS) {
      if (mark.test(src)) err(`${f.rel}: в слое ${layer} есть обращение к браузеру ${mark} — это нарушение чистоты домена/приложения`);
    }
  }
}
const hasDomain = srcFiles.some((f) => f.rel.startsWith('src/domain/'));
const hasTests = files.some((f) => f.rel.startsWith('tests/') && f.rel.endsWith('.test.mjs'));
if (!hasDomain) err('нет слоя src/domain/ — правила игры должны жить отдельно от браузера');
if (!hasTests) err('нет тестов в tests/*.test.mjs — правка без теста не проходит гейт');

/* 12. Тесты как часть гейта */
if (hasTests) {
  try {
    const out = execFileSync('node', ['--test', ...globTests()], { cwd: GAME_DIR, encoding: 'utf8', timeout: 120000, stdio: ['ignore', 'pipe', 'pipe'] });
    const summary = out.trim().split('\n').filter((l) => /^ℹ (tests|pass|fail)/.test(l));
    ok(`тесты: ${summary.join(', ').replace(/ℓ/g, '')}`);
  } catch (e) {
    const out = String(e.stdout ?? '') + String(e.stderr ?? '');
    err(`тесты красные:\n${out.split('\n').filter((l) => /✖|not ok|Assertion|Error/.test(l)).slice(0, 12).join('\n')}`);
  }
}

/* 13. Документация игры */
if (!files.some((f) => f.rel.startsWith('docs/'))) warn('нет папки docs/ — арт-направление, UX-спека и звуковая концепция не зафиксированы');

/* ---------- отчёт ---------- */
const pad = (s, n) => String(s).padEnd(n);
console.log(`\nПроверка игры «${meta.name}» (${NAME})\n${'─'.repeat(60)}`);
for (const n of notes) console.log('  ✓ ' + n);
for (const w of warnings) console.log('  ! ' + w);
for (const e of errors) console.log('  ✗ ' + e);
console.log('─'.repeat(60));
console.log(`Итого: ${errors.length} ошибок, ${warnings.length} предупреждений, ${files.length} файлов`);
if (errors.length) { console.log('СТАТУС: FAIL\n'); process.exit(1); }
console.log('СТАТУС: PASS\n');
