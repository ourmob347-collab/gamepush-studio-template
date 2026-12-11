import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/** Каркас обязан оставаться чистым: в домене и приложении нет браузера. */
const BROWSER = [/\bdocument\b/, /\bwindow\b/, /localStorage/, /AudioContext/, /requestAnimationFrame/];

test('домен и приложение не знают про браузер', () => {
  for (const layer of ['src/domain', 'src/application']) {
    const dir = path.join(process.cwd(), layer);
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) {
      const src = fs.readFileSync(path.join(dir, f), 'utf8');
      for (const mark of BROWSER) {
        assert.ok(!mark.test(src), `${layer}/${f}: обращение к браузеру ${mark}`);
      }
    }
  }
});

test('механика игры не зашита в каркас', () => {
  const dir = path.join(process.cwd(), 'src/domain');
  const files = fs.readdirSync(dir);
  // Разрешены каркасные модули: правила игры и музыкальное настроение — они общие для всех игр.
  const FRAMEWORK = new Set(['index.js', 'README.md', 'music.js']);
  assert.ok(files.every((f) => FRAMEWORK.has(f)),
    `в домене осталась игровая механика: ${files.filter((f) => !FRAMEWORK.has(f)).join(', ')} — её добавляет студия`);
});

test('SDK подключается только через адаптер', () => {
  for (const layer of ['src/domain', 'src/application', 'src/presentation']) {
    const dir = path.join(process.cwd(), layer);
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) {
      const src = fs.readFileSync(path.join(dir, f), 'utf8');
      assert.ok(!/sdk\.games|\/api\/sdk|yagsdk|window\.YaGames/i.test(src), `${layer}/${f}: прямое обращение к SDK`);
    }
  }
});
