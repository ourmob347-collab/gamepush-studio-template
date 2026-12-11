/**
 * Тесты адаптера GamePush. Покраснели — адаптера ещё нет.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const HERE = path.resolve(import.meta.dirname, '..');
const read = (rel) => {
  const f = path.join(HERE, rel);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
};

test('адаптер gamepush.js существует и не тянет Яндекс SDK', () => {
  const src = read('src/infrastructure/gamepush.js');
  assert.ok(src.includes('createGamePush'), 'нет модуля src/infrastructure/gamepush.js с createGamePush');
  assert.ok(!/YaGames|games\.s\.yandex|yandex\.ru\/games/.test(src), 'в адаптере GamePush не должно быть Яндекса');
});

test('шлюз платформы работает через подставной GamePush SDK', async () => {
  const { createPlatformGateway } = await import('../src/infrastructure/platformGateway.js');
  const log = [];
  const fake = {
    isMock: false,
    init: async () => log.push('init'),
    ready: () => log.push('ready'),
    endLoading: () => log.push('endLoading'),
    gameplayStart: () => log.push('start'),
    gameplayStop: () => log.push('stop'),
    save: async (d) => log.push('save:' + JSON.stringify(d)),
    load: async () => ({ best: 7 }),
    showInterstitial: async () => { log.push('interstitial'); return true; },
    showRewarded: async () => { log.push('rewarded'); return true; },
    onVisibility: () => log.push('visibility'),
  };
  const gw = createPlatformGateway(fake);
  await gw.init();
  await gw.save({ best: 1 });
  const data = await gw.load();
  await gw.interstitial();
  await gw.rewarded();
  assert.ok(log.includes('init') && log.includes('save:{"best":1}') && log.includes('interstitial') && log.includes('rewarded'));
  assert.equal(data.best, 7);
});

test('без SDK адаптер уходит в мок и игра не падает', async () => {
  const { createPlatformGateway } = await import('../src/infrastructure/platformGateway.js');
  const p = createPlatformGateway();
  await p.init();
  assert.equal(p.isMock(), true, 'без SDK обязан быть мок');
  await p.save({ probe: 1 });
  assert.equal(typeof (await p.load()), 'object');
  assert.equal(await p.interstitial(), false, 'в моке реклама не показывается');
});

test('игрок ждёт синхронизации перед стартом (gp.player.ready)', () => {
  assert.match(read('src/infrastructure/gamepush.js'), /player\.ready/);
  assert.match(read('src/infrastructure/gamepush.js'), /player\.sync/);
});

test('реклама берёт кулдаун из GamePush, а не сама придумывает задержку', () => {
  const src = read('src/infrastructure/gamepush.js');
  assert.match(src, /showFullscreenAdv|showFullscreen/);
  assert.match(src, /showRewardAdv|showRewarded/);
});

test('game.json объявляет GamePush, а не Яндекс', () => {
  const meta = JSON.parse(read('game.json'));
  assert.ok(!meta.sdk?.candidates?.some((c) => /yandex/.test(c)), 'в каркасе GamePush быть Яндекса');
  assert.match(JSON.stringify(meta), /[Gg]ame[Pp]ush/);
});

test('в index.html нет сниппета Яндекс SDK', () => {
  assert.ok(!/sdk\.games\.s\.yandex|yandex\.ru\/games\/sdk/.test(read('index.html')));
});
