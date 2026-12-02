import assert from 'node:assert/strict';

export async function gameSwitches(browser, baseURL) {
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(baseURL).hostname));
  for (const mode of ['native', 'fallback', 'reduced']) {
    const page = await browser.newPage({
      viewport: mode === 'native' ? { width: 1280, height: 900 } : { width: 390, height: 844 },
      reducedMotion: mode === 'reduced' ? 'reduce' : 'no-preference',
    });
    page.setDefaultTimeout(10_000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      await page.route('**/api/**', route => route.fulfill({ json: { user: null } }));
      if (mode === 'fallback') {
        await page.addInitScript(() => Object.defineProperty(document, 'startViewTransition', { value: undefined }));
      } else if (mode === 'reduced') {
        await page.addInitScript(() => {
          const start = document.startViewTransition.bind(document);
          window.startedViewTransitions = 0;
          document.startViewTransition = (...args) => {
            window.startedViewTransitions++;
            return start(...args);
          };
        });
      }
      await page.goto(`${baseURL}#reaction`);
      await page.locator('.reaction-surface').waitFor();
      await page.locator('.board-card').evaluate(el => Promise.allSettled(el.getAnimations().map(a => a.finished)));
      await page.evaluate(() => {
        window.boardSnapshotEvents = [];
        document.addEventListener('animationstart', event => {
          if (!['::view-transition-old(game-board)', '::view-transition-new(game-board)'].includes(event.pseudoElement)) return;
          window.boardSnapshotEvents.push({ surface: event.pseudoElement, cells: document.querySelectorAll('.sudoku-cell').length });
        });
      });

      await page.locator('#gamePickerButton').click();
      await page.locator('#gameLibrary [data-game="sudoku"]').click();
      await page.locator('.sudoku-cell').last().waitFor();
      if (mode === 'native') {
        await page.waitForFunction(() => new Set(window.boardSnapshotEvents.map(event => event.surface)).size === 2);
        const onReveal = await page.evaluate(() => window.boardSnapshotEvents.find(event => event.surface.includes('-new(')));
        assert.equal(onReveal.cells, 81, 'the incoming snapshot reveals a populated Sudoku board');
      } else if (mode === 'fallback') {
        await page.waitForFunction(() => document.querySelector('.board-card').getAnimations().some(animation =>
          animation.playState === 'running' && animation.effect.getTiming().duration > 0));
      } else {
        assert.equal(await page.evaluate(() => window.startedViewTransitions), 0);
        assert.deepEqual(await page.evaluate(() => window.boardSnapshotEvents), []);
        assert.equal(await page.locator('.board-card').evaluate(el => el.getAnimations().length), 0);
      }

      if (mode === 'native') {
        const quick = name => page.locator('.quick-game').filter({ hasText: name });
        await quick('2048').click();
        await page.waitForFunction(() => location.hash === '#2048' && document.getAnimations().some(animation =>
          animation.effect?.pseudoElement === '::view-transition-new(game-board)'));
        // Click while the outgoing selection is still animating.
        await quick('林间推箱').click({ force: true });
        await page.locator('.sokoban-board').waitFor();
        await page.locator('.sokoban-pad [data-direction="right"]').click();
        assert.equal(await page.locator('#sokobanSteps').textContent(), '1');
        assert.equal(new URL(page.url()).hash, '#sokoban');

        // Direct hash navigation creates browser history entries on this same document.
        await page.goto(`${baseURL}#netwalk`);
        await page.locator('.netwalk-grid').waitFor();
        await page.goBack();
        await page.locator('.sokoban-board').waitFor();
        await page.goForward();
        await page.locator('.netwalk-cell').first().click();
        assert.equal(await page.locator('#netwalkMoves').textContent(), '1');
      }
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  }
  return 'PASS: animated game switching, ready Sudoku snapshots, rapid picks, hash history, fallback and reduced motion';
}
