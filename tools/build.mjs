#!/usr/bin/env node
/**
 * Сборка архива игры для загрузки на Яндекс Игры.
 * index.html обязан лежать в корне архива. Сначала прогоняется check.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const GAME_DIR = path.resolve(import.meta.dirname, '..');
const NAME = path.basename(GAME_DIR);
const meta = JSON.parse(fs.readFileSync(path.join(GAME_DIR, 'game.json'), 'utf8'));
/** Архив собирается внутри репозитория игры: ничего не вылезает за её пределы. */
const DIST = path.join(GAME_DIR, 'dist');
const force = process.argv.includes('--force');

/* 1. Гейт: премодерация */
try {
  const out = execFileSync('node', [path.join(GAME_DIR, 'tools', 'check.mjs')], { encoding: 'utf8', cwd: GAME_DIR });
  process.stdout.write(out);
} catch (e) {
  process.stdout.write(String(e.stdout ?? e.message));
  if (!force) { console.error('Сборка остановлена: проверка не пройдена (или --force, чтобы собрать всё равно)'); process.exit(1); }
  console.warn('Сборка с --force: ошибка проверки пропущена');
}

/* 2. Чистая копия без служебных папок */
fs.mkdirSync(DIST, { recursive: true });
const stage = fs.mkdtempSync(path.join(DIST, 'stage-'));
const SKIP = new Set(['tools', 'docs', 'tests', 'dist', 'node_modules', 'stage', 'AGENTS.md']);
(function copy(dir, rel = '') {
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    if (d.name.startsWith('.') || SKIP.has(d.name)) continue;
    const src = path.join(dir, d.name);
    const r = rel ? `${rel}/${d.name}` : d.name;
    if (d.isDirectory()) { fs.mkdirSync(path.join(stage, r), { recursive: true }); copy(src, r); }
    else fs.copyFileSync(src, path.join(stage, r));
  }
})(GAME_DIR);

if (!fs.existsSync(path.join(stage, meta.entry ?? 'index.html'))) {
  fs.rmSync(stage, { recursive: true, force: true });
  console.error(`В архиве нет точки входа ${meta.entry}`);
  process.exit(1);
}

/* 3. Архив */
const outZip = path.join(DIST, `${meta.id || NAME}.zip`);
fs.rmSync(outZip, { force: true });
execFileSync('zip', ['-r', '-q', '-X', outZip, '.'], { cwd: stage });
fs.rmSync(stage, { recursive: true, force: true });

const size = fs.statSync(outZip).size;
console.log(`Собрано: ${path.relative(path.resolve(GAME_DIR, '..', '..'), outZip)}`);
console.log(`Размер: ${(size / 1024).toFixed(1)} КБ (${(size / 1024 / 1024).toFixed(2)} МБ)`);
const list = execFileSync('unzip', ['-Z1', outZip], { encoding: 'utf8' }).trim().split('\n');
console.log(`Файлов в архиве: ${list.length}`);
console.log(list.map((f) => '  ' + f).join('\n'));
