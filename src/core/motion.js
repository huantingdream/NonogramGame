// Visual effects never own game state. Rapid edits replace earlier effects.
const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
const running = new Set();
const byElement = new WeakMap();
let suppressAnimations = false;
export const motionEnabled = () => !preference.matches;
export function withoutMotion(update) {
  const previous = suppressAnimations;
  suppressAnimations = true;
  try { return update(); } finally { suppressAnimations = previous; }
}
export function animate(element, frames, options = {}) {
  if (!element) return null;
  byElement.get(element)?.cancel();
  if (suppressAnimations || !motionEnabled() || !element.animate) return null;
  let animation;
  try {
    animation = element.animate(frames, {
      duration: 220, easing: 'cubic-bezier(.2,.75,.25,1)', ...options
    });
  } catch (_) {
    // Unsupported keyframes must never interrupt a move, render or win check.
    return null;
  }
  byElement.set(element, animation);
  running.add(animation);
  const clean = () => {
    running.delete(animation);
    if (byElement.get(element) === animation) byElement.delete(element);
  };
  animation.finished.then(clean, clean);
  return animation;
}
export function pop(element, delay = 0) {
  return animate(element, [
    { scale: '.78', opacity: .45 },
    { scale: '1.06', opacity: 1, offset: .65 },
    { scale: '1', opacity: 1 }
  ], { duration: 230, delay, fill: 'backwards' });
}
export function enterBoard(element) {
  animate(element, [{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0' }], { duration: 280 });
}
// 一组元素依次弹跳入场（列表渲染、成绩面板等），延迟封顶避免末尾太迟。
export function staggerPop(elements, step = 45, maxDelay = 480) {
  [...elements].forEach((element, index) => pop(element, Math.min(index * step, maxDelay)));
}
export function cancelMotion(root) {
  for (const animation of running) {
    const element = animation.effect?.target;
    if (!root || element === root || root.contains(element)) animation.cancel();
  }
}
preference.addEventListener('change', () => { if (preference.matches) cancelMotion(); });
