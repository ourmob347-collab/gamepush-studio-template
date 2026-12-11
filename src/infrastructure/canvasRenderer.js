/**
 * Canvas-слой: создание холста под размер экрана и учёт devicePixelRatio.
 * Отрисовку конкретной игры добавляет студия — здесь только техническая база.
 */
export function createCanvas(mount, existing = null) {
  // если холст уже лежит в разметке (index.html), берём его, иначе создаём сами
  const canvas = existing ?? document.createElement('canvas');
  if (!existing) mount?.appendChild(canvas);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { width: w, height: h, ctx };
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', resize);
  return { canvas, resize, initial: resize() };
}
