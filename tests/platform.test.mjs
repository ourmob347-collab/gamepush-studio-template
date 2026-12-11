import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlatformGateway } from '../src/infrastructure/platformGateway.js';
import { PORT_NAMES, requirePort } from '../src/application/ports.js';

/**
 * Тесты системной части каркаса: они одинаковы для любой игры студии.
 * Механику тестируют те тесты, которые пишет студия под конкретную игру.
 */

test('без SDK игра не падает и остаётся играбельной', async () => {
  const p = createPlatformGateway();
  await p.init();
  assert.equal(p.isMock(), true, 'без SDK адаптер обязан уйти в мок');
  await p.save({ probe: 1 });
  assert.equal(typeof (await p.load()), 'object', 'load обязан вернуть объект, даже если хранилища нет');
});

test('шлюз платформы умеет работать с подставным SDK', async () => {
  const log = [];
  const fake = {
    isMock: false,
    init: async () => log.push('init'),
    save: async (d) => log.push('save:' + JSON.stringify(d)),
    load: async () => ({ best: 7 }),
    gameplayStart: () => log.push('start'),
    gameplayStop: () => log.push('stop'),
    showInterstitial: () => log.push('interstitial'),
    showRewarded: () => log.push('rewarded'),
  };
  const p = createPlatformGateway(fake);
  await p.init();
  await p.save({ best: 7 });
  assert.deepEqual(await p.load(), { best: 7 });
  p.gameplayStart();
  assert.deepEqual(log, ['init', 'save:{"best":7}', 'start'], `вызовы ушли не туда: ${log.join(', ')}`);
});

test('команды GameplayAPI безопасны до инициализации адаптера', async () => {
  const p = createPlatformGateway();
  assert.doesNotThrow(() => p.gameplayStart(), 'gameplayStart до init не должен падать');
  assert.doesNotThrow(() => p.gameplayStop());
  await p.init();
});

test('контракты портов проверяются по имени, а не по совпадению', () => {
  assert.ok(PORT_NAMES.length >= 3, 'список портов пуст');
  assert.throws(() => requirePort('renderer', {}), /не реализует/, 'пустая реализация должна отклоняться');
  assert.doesNotThrow(() => requirePort('renderer', { draw() {} }), 'полная реализация проходит проверку');
  assert.throws(() => requirePort('нет-такого'), /Неизвестный порт/);
});
