import assert from 'node:assert/strict';

const resultSelector = 'dialog[data-battle-result]';

function readGuest(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('gejian-jianghu', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result, tx = db.transaction('records');
      const record = tx.objectStore('records').get('guest');
      tx.oncomplete = () => { db.close(); resolve(record.result); };
      tx.onabort = () => reject(tx.error);
    };
  }));
}

export async function dismissBattleResult(page) {
  const result = page.locator(resultSelector);
  await result.locator('[data-battle-continue]').click();
  await result.waitFor({state:'hidden'});
}

async function inspectBattleResult(page, outcome, key) {
  const result = page.locator(resultSelector);
  await result.waitFor();
  assert.equal(await result.getAttribute('data-battle-result'), outcome);
  assert.ok(await result.evaluate(el => el.matches(':modal') && el.contains(document.activeElement)));
  assert.ok(await page.locator('[data-journey-phase="combat"]').isVisible(), 'the battlefield remains behind the result');
  assert.equal(await page.locator('.jh-report, [data-journey-phase="clue"]').count(), 0);
  const proceed = result.locator('[data-battle-continue]');
  assert.ok(await proceed.evaluate(el => {
    const b = el.getBoundingClientRect();
    return b.top >= 0 && b.bottom <= innerHeight && el.contains(document.elementFromPoint(b.x + b.width/2, b.y + b.height/2));
  }), 'the next action is visible and reachable without scrolling');
  const before = await readGuest(page);
  await proceed.focus();
  await page.keyboard.press(key);
  await result.waitFor({state:'hidden'});
  assert.deepEqual(await readGuest(page), before, 'closing a combat summary must not take a story action or pay a reward');
  return before.save;
}

export async function playRetreatTrip(page) {
  await page.locator('[data-journey-phase="event"] [data-choice]:enabled').first().click();
  const retreat = page.locator('[data-journey-phase="combat"] [data-choice="retreat"]');
  await retreat.waitFor();
  const hp = await page.locator('.jh-duel progress').evaluateAll(bars => bars.map(bar => bar.value));
  const before = await readGuest(page);
  await retreat.click();
  const result = page.locator(resultSelector);
  await result.waitFor();
  assert.match(await result.innerText(), /尚未出招/);
  assert.deepEqual(await result.locator('progress').evaluateAll(bars => bars.map(bar => bar.value)), hp);
  const save = await inspectBattleResult(page, 'retreat', 'Escape');
  assert.deepEqual(save.clues, before.save.clues);
  assert.deepEqual(save.equipment, before.save.equipment);
  assert.equal(save.lastReport.won, false);
  const report = page.locator('.jh-report');
  await report.waitFor();
  await page.reload();
  await report.waitFor();
  assert.equal(await page.locator(resultSelector).isVisible(), false);
  assert.deepEqual((await readGuest(page)).save, save);
  await report.getByRole('button', {name:/收好战报/}).click();
  await report.waitFor({state:'hidden'});
}

export async function playDefeatTrip(page) {
  await page.locator('[data-journey-phase="event"] [data-choice]:enabled').first().click();
  const duel = page.locator('[data-journey-phase="combat"]');
  const result = page.locator(resultSelector);
  // On the first chapter's last route this sword apprentice can survive the round
  // limit by guarding, but cannot defeat the opponent with counters alone.
  for (let round = 0; round < 10; round++) {
    const step = await duel.getAttribute('data-step');
    await duel.locator('[data-choice="guard"]').click();
    await page.waitForFunction(previous => document.querySelector('dialog[data-battle-result][open]') ||
      document.querySelector('[data-journey-phase="combat"]')?.dataset.step !== previous, step);
    if (await result.isVisible() || !await duel.count()) break;
  }
  await result.waitFor();
  assert.equal(await result.getAttribute('data-battle-result'), 'defeat');
  const before = await readGuest(page);
  assert.ok(before.save.trip);
  await dismissBattleResult(page);
  const report = page.locator('.jh-report');
  await report.waitFor();
  const returned = await readGuest(page);
  assert.equal(returned.revision, before.revision + 1, 'returning sends exactly one action');
  assert.equal(returned.save.trip, null);
  assert.equal(returned.save.lastReport.tripId, before.save.trip.id);
  assert.equal(returned.save.lastReport.won, false);
  assert.deepEqual(returned.save.clues, before.save.clues);
  assert.equal(await page.locator('[data-dispatch]').count(), 0, 'the report has its own screen before picking another route');
  await report.getByRole('button', {name:/收好战报/}).click();
  await report.waitFor({state:'hidden'});
}

// Each chapter's last investigation always has a confrontation, whatever the random encounter.
export async function playAutoCombatTrip(page, {reloadAtVictory = false} = {}) {
  const event = page.locator('[data-journey-phase="event"]');
  const duel = page.locator('[data-journey-phase="combat"]');
  const proof = page.locator('[data-journey-phase="proof"]');
  const clue = page.locator('[data-journey-phase="clue"]');
  const toggle = page.locator('[data-auto-combat]');
  const manual = duel.locator('[data-auto-combat][aria-pressed="false"]');
  const automatic = duel.locator('[data-auto-combat][aria-pressed="true"]');
  const report = page.locator('.jh-report');

  await event.waitFor();
  assert.equal(await toggle.count(), 0);
  await event.locator('[data-choice]:enabled').first().click();
  await manual.click();
  await automatic.click();
  await manual.waitFor();
  const pausedStep = await duel.getAttribute('data-step');
  // Allow more than two turns' playback time to catch a leaked scheduled move.
  await page.waitForTimeout(1800);
  assert.equal(await duel.getAttribute('data-step'), pausedStep);

  await manual.click();
  await automatic.waitFor();
  await duel.locator('[data-choice="guard"]').click();
  await page.locator('[data-journey-phase="combat"][data-step="' + (Number(pausedStep) + 1) + '"]').waitFor();
  await manual.waitFor();

  await manual.click();
  await automatic.waitFor();
  await page.getByRole('button', {name:'行囊', exact:true}).click();
  await page.getByRole('button', {name:'客栈', exact:true}).click();
  await manual.waitFor();
  await manual.click();
  await automatic.waitFor();
  await page.reload();
  await manual.waitFor();
  const resumedStep = await duel.getAttribute('data-step');
  await page.waitForTimeout(1800);
  assert.equal(await duel.getAttribute('data-step'), resumedStep);
  await manual.click();
  const result = page.locator(resultSelector);
  await result.waitFor({timeout:15000});
  assert.equal(await result.locator('progress').last().evaluate(bar => bar.value), 0, 'a victory shows the defeated opponent at zero health');
  const atVictory = await readGuest(page);
  // Let the previous auto turn cadence pass while the result is still open.
  await page.waitForTimeout(1000);
  assert.ok(await result.isVisible());
  assert.deepEqual(await readGuest(page), atVictory);
  if (reloadAtVictory) {
    assert.equal(await result.getAttribute('data-battle-result'), 'victory');
    await page.reload();
    await proof.waitFor();
    assert.equal(await result.isVisible(), false, 'a refresh resumes the unanswered deduction without replaying the victory');
    assert.deepEqual(await readGuest(page), atVictory);
  } else {
    const victorious = await inspectBattleResult(page, 'victory', 'Enter');
    assert.ok(victorious.trip, 'the main clue is still waiting for a player decision');
  }
  await proof.waitFor();
  assert.equal(await toggle.count(), 0, 'automatic combat leaves the deduction to the player');
  await proof.locator('[data-evidence]').last().click();
  await proof.locator('[data-witness]').click();
  await proof.locator('[data-choice="silver-cart"]').click();
  await clue.waitFor();
  assert.ok(Number(await clue.getAttribute('data-step')) > Number(resumedStep));
  assert.equal(await toggle.count(), 0);
  await clue.locator('[data-choice]:enabled').first().click();
  await report.waitFor();
  const beforeReload = await report.innerText();
  const wallet = await page.locator('.jh-wallet').innerText();
  await page.reload();
  await report.waitFor();
  assert.equal(await report.count(), 1);
  assert.equal(await report.innerText(), beforeReload);
  assert.equal(await page.locator('.jh-wallet').innerText(), wallet);
  return ['event', 'combat', 'proof', 'clue'];
}
