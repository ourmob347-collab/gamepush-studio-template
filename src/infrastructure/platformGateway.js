/**
 * Инфраструктура: шлюз платформы.
 * Превращает адаптер GamePush в порт, который знает слой приложения.
 * Если SDK не доступен, адаптер уже включил мок — игра не падает ни при каком раскладе.
 */
import { GamePush } from './gamepush.js';

export function createPlatformGateway(sdk = GamePush) {
  return {
    isMock: () => !!sdk.isMock,
    async init() { await sdk.init(); return this; },
    ready: () => sdk.ready?.(),
    endLoading: () => sdk.endLoading?.(),
    gameplayStart: () => sdk.gameplayStart(),
    gameplayStop: () => sdk.gameplayStop(),
    save: (data) => sdk.save(data),
    load: (keys) => sdk.load(keys),
    interstitial: () => sdk.showInterstitial(),
    rewardMode: () => sdk.rewardMode?.() ?? null,
    rewarded: () => sdk.showRewarded(),
    rewardedCapReached: () => !!sdk.rewardedCapReached?.(),
    requestReview: () => sdk.requestReview?.(),
    showSticky: () => sdk.showSticky?.(),
    interstitialAllowed: () => !!sdk.interstitialAllowed?.(),
    onVisibility: (fn) => sdk.onVisibility(fn),
  };
}
