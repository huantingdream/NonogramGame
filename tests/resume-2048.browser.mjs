import assert from 'node:assert/strict';
import { trace2048 } from '../src/games/puzzle-logic.js';

async function readGame(page) {
  await page.locator('.tiles-grid .tile').last().waitFor();
  return {
    tiles: (await page.locator('.tiles-grid .tile').allTextContents()).map(Number),
    score: Number(await page.locator('#tileScore').textContent()),
    puzzle: await page.locator('#puzzleNumber').textContent(),
  };
}

function playableDirection(tiles) {
  const options = ['left', 'down', 'right', 'up'].map(direction => ({
    direction, move: trace2048(tiles, direction),
  }));
  return options.filter(option => option.move.changed).sort((a, b) => b.move.score - a.move.score)[0].direction;
}

async function move(page, direction) {
  await page.locator(`#boardToolbar [data-direction="${direction}"]`).click();
}

async function choose(page, game) {
  await page.locator('#gamePickerButton').click();
  await page.locator(`#gameLibrary [data-game="${game}"]`).click();
}

export async function resume2048(browser, baseURL) {
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(baseURL).hostname));
  const contextOptions = { viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' };
  const context = await browser.newContext(contextOptions);
  let resumedContext;
  try {
    const page = await context.newPage();
    await page.route('**/api/**', route => route.fulfill({ json: { user: null } }));
    await page.clock.install();
    await page.goto(`${baseURL}#2048`);
    let game = await readGame(page);
    for (let turn = 0; turn < 12 && (turn < 3 || game.score === 0); turn++) {
      await move(page, playableDirection(game.tiles));
      await page.clock.fastForward(1000);
      game = await readGame(page);
    }
    assert.ok(game.score > 0);

    // Compare a restored browser with an uninterrupted copy through several spawns.
    resumedContext = await browser.newContext({ ...contextOptions, storageState: await context.storageState() });
    const restored = await resumedContext.newPage();
    await restored.route('**/api/**', route => route.fulfill({ json: { user: null } }));
    await restored.clock.install();
    await restored.goto(`${baseURL}#2048`);
    assert.deepEqual(await readGame(restored), game);
    const elapsed = await restored.locator('#timer').textContent();
    assert.notEqual(elapsed, '00:00');
    await restored.clock.fastForward(15000);
    assert.equal(await restored.locator('#timer').textContent(), elapsed, 'wait for input before resuming the clock');
    for (let turn = 0; turn < 5; turn++) {
      const direction = playableDirection(game.tiles);
      await move(page, direction);
      await move(restored, direction);
      game = await readGame(page);
      assert.deepEqual(await readGame(restored), game);
    }
    await restored.clock.fastForward(3000);
    assert.notEqual(await restored.locator('#timer').textContent(), elapsed);

    await choose(page, 'sokoban');
    await page.locator('.sokoban-board').waitFor();
    await choose(page, '2048');
    assert.deepEqual(await readGame(page), game);
    await page.reload();
    assert.deepEqual(await readGame(page), game);

    await page.locator('#dailyButton').click();
    await page.locator('[data-daily-game="2048"]').click();
    await page.waitForFunction(() => document.querySelector('#tileScore')?.textContent === '0');
    const daily = await readGame(page);
    assert.equal(daily.score, 0);
    assert.equal(daily.tiles.filter(Boolean).length, 2);
    await move(page, playableDirection(daily.tiles));
    await page.getByRole('button', { name: /重玩今日挑战/ }).click();
    assert.deepEqual(await readGame(page), daily, 'daily retry uses the same seed');
    await page.getByRole('button', { name: '返回普通局' }).click();
    assert.deepEqual(await readGame(page), game, 'daily play preserves the regular game');

    // Keep one running tab on an older move. Leaving it must preserve the newer move from the second tab.
    await move(page, playableDirection(game.tiles));
    const otherTab = await context.newPage();
    await otherTab.route('**/api/**', route => route.fulfill({ json: { user: null } }));
    await otherTab.goto(`${baseURL}#2048`);
    await move(otherTab, playableDirection((await readGame(otherTab)).tiles));
    const newer = await readGame(otherTab);
    await page.reload();
    assert.deepEqual(await readGame(page), newer);
    await otherTab.close();

    await page.locator('#tileNew').click();
    await page.reload();
    const fresh = await readGame(page);
    assert.equal(fresh.score, 0);
    assert.equal(fresh.tiles.filter(Boolean).length, 2);
    assert.equal(await page.locator('#timer').textContent(), '00:00');
  } finally {
    if (resumedContext) await resumedContext.close();
    await context.close();
  }
  return 'PASS: 2048 resumes its board, score, timer and random sequence; daily play and reset are isolated';
}
