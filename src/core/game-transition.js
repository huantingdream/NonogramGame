import { animate, motionEnabled } from './motion.js';

// The current game stays on screen while the next puzzle is prepared.
// The update passed here is synchronous so the two snapshots are playable boards.
export function createGameTransition() {
  const root = document.documentElement;
  const board = document.querySelector('.board-card');
  let active = null;

  function cancel() {
    if (active) active.skipTransition();
    active = null;
    delete root.dataset.gameSwitch;
  }

  function slideIn(update) {
    const oldHeight = board.getBoundingClientRect().height;
    update();
    const newHeight = board.getBoundingClientRect().height;
    animate(board, [
      { height: oldHeight + 'px', overflow: 'clip', opacity: .8, transform: 'translateX(10px)' },
      { height: newHeight + 'px', overflow: 'clip', opacity: 1, transform: 'translateX(0)' }
    ], { duration: 300 });
    for (const part of document.querySelectorAll('.banner-copy, .settings-card')) {
      animate(part, [{ opacity: .65, translate: '7px 0' }, { opacity: 1, translate: '0 0' }], { duration: 220 });
    }
  }

  function run(update) {
    if (!motionEnabled() || document.hidden) return update();
    if (typeof document.startViewTransition !== 'function') return slideIn(update);

    root.dataset.gameSwitch = '';
    let transition;
    try {
      transition = document.startViewTransition(update);
    } catch {
      delete root.dataset.gameSwitch;
      return slideIn(update);
    }
    active = transition;
    // A second choice (or a theme change) can skip the snapshots. The browser
    // still runs the update, whose caller checks that the choice is current.
    transition.ready.catch(() => {});
    const finish = () => {
      if (active !== transition) return;
      active = null;
      delete root.dataset.gameSwitch;
    };
    transition.finished.then(finish, finish);
    return transition.updateCallbackDone;
  }

  return { run, cancel };
}
