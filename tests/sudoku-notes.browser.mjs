import assert from 'node:assert/strict';

async function exerciseNotes(page, baseURL, touch) {
  const activate = locator => touch ? locator.tap() : locator.click();
  const digit = async n => {
    if (touch) await page.locator(`#boardToolbar [data-number="${n}"]`).tap();
    else await page.keyboard.press(n ? String(n) : 'Delete');
  };
  const notes = page.locator('[data-sudoku-mode="notes"]');
  const fill = page.locator('[data-sudoku-mode="fill"]');
  const undo = page.locator('#sudokuUndoButton');
  const cells = page.locator('.sudoku-cell');
  const blank = page.locator('.sudoku-cell:not(.given)').first();
  const given = page.locator('.sudoku-cell.given').first();

  await page.goto(`${baseURL}#sudoku`);
  await blank.waitFor();
  assert.equal(await fill.getAttribute('aria-pressed'), 'true');
  if (touch) await activate(notes);
  else await page.keyboard.press('n');
  assert.equal(await notes.getAttribute('aria-pressed'), 'true');
  await activate(given);
  const original = await given.textContent();
  await digit(1);
  await digit(0);
  assert.equal(await given.textContent(), original);
  assert.equal(await undo.isDisabled(), true, 'a given cell cannot be edited');

  await activate(blank);
  await digit(8);
  await digit(2);
  assert.equal(await blank.textContent(), '28');
  assert.match(await blank.getAttribute('aria-label'), /候选|笔记/);
  assert.equal(await blank.locator('.sudoku-note[data-digit="2"]').textContent(), '2');
  assert.equal(await blank.locator('.sudoku-note[data-digit="8"]').textContent(), '8');
  assert.equal(await page.locator('.sudoku-cell.dup').count(), 0, 'notes are excluded from conflict checks');
  await digit(2);
  assert.equal(await blank.textContent(), '8', 'entering a note again removes it');
  await activate(undo);
  assert.equal(await blank.textContent(), '28');
  await digit(0);
  assert.equal(await blank.textContent(), '');
  await activate(undo);
  assert.equal(await blank.textContent(), '28', 'undo restores all erased notes');

  await activate(fill);
  await digit(5);
  assert.equal(await blank.textContent(), '5');
  assert.equal(await blank.locator('.sudoku-notes').count(), 0);
  await activate(notes);
  await digit(3);
  await digit(0);
  assert.equal(await blank.textContent(), '5', 'note entry leaves filled digits intact');
  if (touch) await activate(undo);
  else await page.keyboard.press('Control+z');
  assert.equal(await blank.textContent(), '28');
  await activate(page.locator('#sudokuSubmitButton'));
  assert.equal(await page.locator('#victoryModal').isVisible(), false);
  assert.equal(await page.locator('#gameStatus').getAttribute('data-tone'), 'incorrect');
  assert.match(await page.locator('#toast').textContent(), /空格/);

  await activate(page.locator('#sudokuNewGameButton'));
  await page.waitForFunction(() => document.querySelector('#sudokuUndoButton')?.disabled);
  assert.equal(await page.locator('.sudoku-notes').count(), 0);
  assert.equal(await fill.getAttribute('aria-pressed'), 'true');
  assert.equal(await cells.count(), 81);
  await activate(notes);
  await activate(blank);
  await digit(9);
  assert.equal(await blank.textContent(), '9');
  await activate(page.locator('#dailyButton'));
  await activate(page.locator('[data-daily-game="sudoku"]'));
  await page.waitForFunction(() => document.querySelector('#sudokuDifficultyPicker [data-difficulty="normal"]')?.getAttribute('aria-checked') === 'true');
  assert.equal(await page.locator('.sudoku-notes').count(), 0);
  assert.equal(await fill.getAttribute('aria-pressed'), 'true');
  assert.equal(await undo.isDisabled(), true);
  assert.equal(await cells.count(), 81);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

async function peerNotes(page) {
  const blanks = await page.locator('.sudoku-cell:not(.given)').evaluateAll(nodes => nodes.map(cell => ({
    row: Number(cell.dataset.row), col: Number(cell.dataset.col),
  })));
  const box = cell => Math.floor(cell.row / 3) * 3 + Math.floor(cell.col / 3);
  for (const origin of blanks) {
    const row = blanks.find(b => b.row === origin.row && box(b) !== box(origin));
    const col = blanks.find(b => b.col === origin.col && box(b) !== box(origin));
    const block = blanks.find(b => b.row !== origin.row && b.col !== origin.col && box(b) === box(origin));
    const outside = blanks.find(b => b.row !== origin.row && b.col !== origin.col && box(b) !== box(origin));
    if (!row || !col || !block || !outside) continue;
    const [cell, rowPeer, colPeer, boxPeer, distant] = [origin, row, col, block, outside].map(b =>
      page.locator(`.sudoku-cell[data-row="${b.row}"][data-col="${b.col}"]`));
    const all = [cell, rowPeer, colPeer, boxPeer, distant];
    await page.keyboard.press('n');
    for (const target of all) {
      await target.click();
      await page.keyboard.press('6');
      await page.keyboard.press('7');
    }
    assert.equal(await page.locator('.sudoku-cell.dup').count(), 0, 'matching notes in peer cells are not conflicts');
    await page.keyboard.press('n');
    await cell.click();
    await page.keyboard.press('6');
    assert.deepEqual(await Promise.all(all.map(t => t.textContent())), ['6', '7', '7', '7', '67']);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await Promise.all(all.map(t => t.textContent())), Array(5).fill('67'),
      'one undo restores notes in the selected cell and every affected peer');
    return;
  }
  assert.fail('expected an editable cell with row, column, block and unrelated empty cells');
}

export async function sudokuNotes(browser, baseURL) {
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(baseURL).hostname));
  for (const touch of [false, true]) {
    const page = await browser.newPage({
      viewport: { width: touch ? 320 : 1280, height: 860 },
      hasTouch: touch,
      isMobile: touch,
      colorScheme: touch ? 'dark' : 'light',
      reducedMotion: 'reduce',
    });
    try {
      await page.route('**/api/**', route => route.fulfill({ json: { user: null } }));
      await exerciseNotes(page, baseURL, touch);
      if (!touch) await peerNotes(page);
    } finally { await page.close(); }
  }
  return 'PASS: Sudoku candidate entry, erasing, undo, given cells, new puzzles and daily resets with keyboard and touch';
}
