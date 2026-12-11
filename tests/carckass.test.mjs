/**
 * Тесты каркаса как такового: цикл, клавиши, разблокировка звука.
 * Эти проверки одинаковы для любой игры студии — поэтому они в шаблоне, а не в игре.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const HERE = path.resolve(import.meta.dirname, '..');
const read = (rel) => fs.readFileSync(path.join(HERE, rel), 'utf8');

test('исключение в шаге цикла не убивает цикл', async () => {
  // Игровая механика пишется студиями и ошибается. Каркас обязан это пережить:
  // один плохой кадр — не повод навечно останавливать игру.
  const src = read('src/presentation/app.js');
  assert.match(src, /try\s*\{[\s\S]{0,200}step\(dt\)/, 'шаг цикла не обёрнут в try/catch');
  assert.match(src, /requestAnimationFrame\(frame\)/);
});

test('в каркасе нет игровой механики чужой игры', () => {
  // Каркас — это SDK, звук, переводы и реклама. Клавиши scan/pack/cash — это
  // механика «Пункта выдачи», её место в игре, а не в шаблоне.
  const keys = read('src/presentation/keys.js');
  // ищем игровые действия как значения-строки: служебный `return` в JS — не механика
  for (const forbidden of ['scan', 'pack', 'cash', 'coffee']) {
    assert.ok(!keys.includes(forbidden), `keys.js содержит игровое действие «${forbidden}»`);
  }
  assert.ok(!/'return'|"return"/.test(keys), "keys.js содержит игровое действие «return»");
});

test('клавиши работают в любой раскладке', () => {
  const keys = read('src/presentation/keys.js');
  // e.key зависит от раскладки: на русской «ь» вместо «m». Привязка идёт по e.code.
  assert.match(keys, /e\.code|KeyM|Digit/, 'клавиши привязаны к e.key — на другой раскладке не сработают');
});

test('звук поднимается по жесту и не падает без AudioContext', () => {
  const src = read('src/presentation/app.js');
  assert.match(src, /unlockAudio/);
  assert.match(src, /try\s*\{[\s\S]{0,120}resume/);
});

test('game.json содержит название игры, а не заглушку', () => {
  const meta = JSON.parse(read('game.json'));
  assert.ok(meta.name && meta.name !== 'Игра', 'название-заглушка попадёт на страницу и в тайтл');
});

test('шлюз не теряет this при деструктуризации', async () => {
  // const { init, save } = createPlatformGateway() — типичная ошибка:
  // если метод опирается на this, при такой записи он падает.
  const { createPlatformGateway } = await import('../src/infrastructure/platformGateway.js');
  const p = createPlatformGateway();
  const { init, save, load } = p;
  await init();
  await save({ best: 3 });
  assert.equal(typeof (await load()), 'object');
});

test('в моке rewarded честен: награда не выдаётся там, где рекламы нет', async () => {
  // Мок нужен, чтобы игру можно было проверить без сети. Но «награда получена»
  // в моке — это обман разработчика: он решает, что реклама работает.
  const { createPlatformGateway } = await import('../src/infrastructure/platformGateway.js');
  const p = createPlatformGateway();
  await p.init();
  const got = await p.rewarded();
  assert.equal(got, false, 'в моке награда не должна считаться полученной');
  assert.equal(p.isMock(), true);
});

test('язык площадки не перебивает осознанный выбор игрока', async () => {
  // Игрок выбрал английский в настройках, а площадка говорит «de»:
  // язык площадки — источник истины при первом запуске, но сохранённый выбор
  // игрока осознаннее автоматики. Неподдерживаемый язык площадки не должен
  // затирать то, что игрок выбрал руками.
  const { pickLanguage } = await import('../src/presentation/langPick.js');
  assert.equal(pickLanguage({ platform: 'de', saved: 'en' }), 'en',
    'площадка дала неподдерживаемый язык — обязан выиграть сохранённый выбор');
  assert.equal(pickLanguage({ platform: 'ru', saved: 'en' }), 'en',
    'площадка дала поддерживаемый язык, но игрок выбрал другой — увааем игрока');
  assert.equal(pickLanguage({ platform: 'ru' }), 'ru', 'без сохранённого выбора берём площадку');
  assert.equal(pickLanguage({ saved: 'en', browser: 'de' }), 'en');
  assert.equal(pickLanguage({ browser: 'fr' }), 'en', 'непонятный язык браузера — резервный английский');
});

test('шлюз покрывает весь порт Platform', async () => {
  // requirePort требует от платформы эти методы — значит и шлюз обязан их отдавать,
  // иначе игра обращается к порту, получает undefined и падает не там, где надо.
  const { requirePort } = await import('../src/application/ports.js');
  const { createPlatformGateway } = await import('../src/infrastructure/platformGateway.js');
  const gateway = createPlatformGateway();
  await gateway.init();
  assert.doesNotThrow(() => requirePort('platform', gateway), 'шлюз не покрывает порт Platform');
  // и всё, что обещает шлюз, действительно существует
  for (const method of ['ready', 'endLoading', 'save', 'load', 'interstitial', 'rewarded',
    'rewardedCapReached', 'requestReview', 'onVisibility', 'showSticky']) {
    assert.equal(typeof gateway[method], 'function', `шлюз не отдаёт ${method}`);
  }
});

test('load не путает пустой профиль с отсутствием данных', async () => {
  // Игрок только что зарегистрировался: облако вернуло {} — это «профиль пуст»,
  // а не «сейва нет». Уходить в localStorage в этом случае wrongly.
  const src = read('src/infrastructure/gamepush.js');
  assert.ok(!/Object\.keys\(d\)\.length/.test(src),
    'load считает пустой объект «нет данных» и зря уходит в локальный фоллбэк');
});

test('реклама за вознаграждение не показывается без кулдауна и не чаще нормы', () => {
  // Модерация возвратит игру за слишком частую полноэкранную рекламу.
  const src = read('src/infrastructure/gamepush.js');
  assert.match(src, /lastInterstitial|INTERSTITIAL_GAP/, 'нет защиты от частых показов');
});

test('boot поднимает платформу и ждёт её готовности', async () => {
  // Каркас обязан сам инициализировать SDK: если этого не делает boot(),
  // игра получает мок и не знает, что облачных сейвов нет.
  const src = read('src/presentation/app.js');
  assert.match(src, /platform\.init|createPlatformGateway/, 'boot не подключает платформу');
  // готовность площадки: либо await platform.ready(), либо вызов с ?. — оба варианта честные
  assert.match(src, /platform\.ready|\.ready\b/, 'boot не дожидался готовности площадки');
});

test('на странице нет браузерной прокрутки', () => {
  // Критерий площадок: прокрутки быть не должно, игра держится в рамках вьюпорта.
  const css = read('src/presentation/styles.css');
  assert.match(css, /overflow:\s*hidden/, 'нет overflow:hidden — на мобильных появится прокрутка');
});

test('тайтл вкладки не заглушка и совпадает с названием игры', () => {
  const meta = JSON.parse(read('game.json'));
  const html = read('index.html');
  assert.ok(html.includes('<title>' + meta.name + '</title>'),
    'тайтл должен быть названием игры, а не «Игра»');
  assert.ok(!/name="Каркас|<title>Игра</.test(html));
});

test('язык страницы берётся из игры, а не зашит как русский', () => {
  const html = read('index.html');
  // Каркас идёт на зарубежные площадки: жёстко зашитый lang="ru" врёт скринридерам
  const m = /<html lang="([^"]+)"/.exec(html);
  assert.ok(m, 'у страницы нет lang');
  assert.ok(m[1] !== 'ru' || JSON.parse(read('game.json')).i18n?.ru, 'lang зашит и не связан с i18n игры');
});
