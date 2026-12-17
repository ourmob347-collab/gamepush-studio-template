import test from 'node:test';
import assert from 'node:assert/strict';

function install(t, key, value) {
  const old = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, value });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, key, old);
    else delete globalThis[key];
  });
}

let number = 0;
async function boot() {
  const { GamePush, setStorageKey } = await import('../src/infrastructure/gamepush.js?test=' + ++number);
  setStorageKey('test');
  await GamePush.init();
  await GamePush.ready();
  return GamePush;
}

test('мок восстанавливает несколько локальных записей после перезагрузки', async t => {
  const storage = new Map();
  install(t, 'localStorage', {
    getItem: k => storage.get(k) ?? null,
    setItem: (k, v) => storage.set(k, v),
  });
  const game = await boot();
  await game.save({ best: 7 });
  await game.save({ lang: 'ru' });
  const reloaded = await boot();
  assert.deepEqual(await reloaded.load(), { best: 7, lang: 'ru' });
  assert.deepEqual(await reloaded.load(['best']), { best: 7 });
});

test('реальный пустой профиль имеет приоритет над локальной записью', async t => {
  install(t, 'localStorage', { getItem: () => '{"old":1}' });
  install(t, 'window', { gamePush: { player: { data: {} } } });
  assert.deepEqual(await (await boot()).load(), {});
});

test('принудительный мок работает без доступа к хранилищу', async t => {
  install(t, 'localStorage', {
    getItem() { throw Error('private'); },
    setItem() { throw Error('private'); },
  });
  install(t, 'window', { gamePush: { player: { data: { best: 99 } } } });
  install(t, 'location', { search: '?mock=1' });
  const game = await boot();
  await game.save({ best: 3 });
  assert.deepEqual(await game.load(), { best: 3 });
  assert.equal(await game.showRewarded(), false);
});

test('награда требует явного подтверждения SDK', async t => {
  const ads = {};
  install(t, 'window', { gamePush: { ads } });
  const game = await boot();
  assert.equal(await game.showRewarded(), false);
  for (const result of [false, {}, null, undefined, { rewarded: false }, { rewarded: 'false' }]) {
    ads.showRewardAdv = async () => result;
    assert.equal(await game.showRewarded(), false);
  }
  for (const result of [true, { rewarded: true }]) {
    ads.showRewardAdv = async () => result;
    assert.equal(await game.showRewarded(), true);
  }
});

for (const [method, sdkMethod] of [['showRewarded', 'showRewardAdv'], ['showInterstitial', 'showFullscreenAdv']]) {
  test(method + ' возвращает false и возобновляет игру после ошибки SDK', async t => {
    const calls = [];
    install(t, 'window', { gamePush: {
      gameplay: { start: () => calls.push('start'), stop: () => calls.push('stop') },
      ads: { [sdkMethod]: async () => { throw Error('offline'); } },
    } });
    const game = await boot();
    assert.equal(await game[method](), false);
    assert.deepEqual(calls, ['stop', 'start']);
  });
}

test('SDK доступен, когда колбэк index.html сработал до импорта приложения', async t => {
  install(t, 'window', { __gamePushInstance: { player: { data: { best: 12 } } } });
  const game = await boot();
  assert.equal(game.isMock, false);
  assert.deepEqual(await game.load(), { best: 12 });
});

test('полноэкранный показ требует доступного SDK и соблюдает паузу', async t => {
  const ads = {};
  install(t, 'window', { gamePush: { ads } });
  const game = await boot();
  assert.equal(await game.showInterstitial(), false);
  ads.showFullscreenAdv = async () => true;
  assert.equal(await game.showInterstitial(), true);
  assert.equal(await game.showInterstitial(), false);
});

test('Повтор требует подтверждения. Пустой инвентарь SDK не предлагает показ',async t=>{
  const ads={isRewardedVideoAvailable:false, showRewardedVideo:async()=>true};
  install(t,'window',{gamePush:{ads}});
  const sdk=await boot();
  assert.equal(sdk.rewardMode(),null);
  assert.equal(await sdk.showRewarded(),false);
  ads.isRewardedVideoAvailable=true;
  assert.equal(sdk.rewardMode(),'live');
  assert.equal(await sdk.showRewarded(),true);
  ads.showRewardedVideo=async()=>({rewarded:false});
  assert.equal(await sdk.showRewarded(),false);
});

test('Пробный показ доступен только при явном включении тестового режима',async t=>{
  const location={search:'?mockreward=1'};
  install(t,'location',location);
  const sdk=await boot();
  assert.equal(sdk.rewardMode(),null);
  assert.equal(await sdk.showRewarded(),false);
  location.search='?mock=1&mockreward=1';
  assert.equal(sdk.rewardMode(),'test');
  assert.equal(await sdk.showRewarded(),true);
});
