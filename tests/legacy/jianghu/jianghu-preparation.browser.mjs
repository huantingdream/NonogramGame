import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { act, availableLeads, basicMoveNames, CLUES, getCase, validSave } from '../../../shared/jianghu/index.js';
import { OBJECTIVE_CONTENT, PROOFS } from '../../../shared/jianghu/case-content.js';
import { loadSave } from './jianghu-layout.browser.mjs';
import { guest } from './jianghu-cases.browser.mjs';
import { playTrip } from './jianghu.browser.mjs';

function escortFixture() {
  const hero = act(null, { type: 'create', sectId: 'sword' });
  return { ...hero, xp: 350, clues: CLUES.slice(0, 3).map(row => row.id),
    inventory: [...hero.inventory, 'river-knot', 'bronze-ring', 'oil-cape', 'boat-vest'],
    equipment: { ...hero.equipment, charm: 'bronze-ring', armor: 'boat-vest' } };
}

async function oneScreen(page, label) {
  const over = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth,
    document.documentElement.scrollHeight - innerHeight]);
  assert.ok(over[0] <= 1 && over[1] <= 2, label + ' overflowed by ' + over.join('×'));
}

async function play(browser, base, viewport) {
  const mobile = viewport.width < 500;
  const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const dispatch = page.locator('[data-dispatch]');
  const region = page.locator('.jh-dispatch .jh-region select');
  const mode = page.locator('[data-lead-mode]');
  const leads = page.locator('[data-lead-select]');
  const gear = page.locator('[data-route-gear]');
  const tab = name => page.getByRole('button', { name, exact: true });
  async function load(save) {
    assert.ok(validSave(save));
    await loadSave(page, save);
    await dispatch.waitFor();
  }
  try {
    await page.goto(new URL('/jianghu/', base).href);
    const hero = escortFixture();
    await load(hero);
    await region.selectOption('ferry');
    await page.locator('[data-route="reed-channel"]').click();
    assert.match(await gear.innerText(), /保住渡船/);
    assert.equal(await gear.locator('[data-route-move]').innerText(), '首回合用「' + basicMoveNames(hero.sectId).strike + '」');
    assert.match(await gear.innerText(), /换下压舱铜环/);
    await oneScreen(page, '芦花水汊换装');
    await tab('行囊').click();
    await page.locator('.jh-inventory').getByRole('button', { name: /平安水结/ }).click();
    assert.match(await page.locator('[data-gear-purpose]').innerText(), /芦花水汊.*保住渡船/);
    await tab('客栈').click();
    assert.match(await dispatch.innerText(), /出发 · 芦花水汊/);
    if (mobile) await page.locator('.jh-hero-trigger').click();
    await page.locator('[data-training-open]:visible').click();
    await tab('回客栈 →').click();
    assert.equal(await region.inputValue(), 'ferry');
    assert.match(await dispatch.innerText(), /芦花水汊/);

    await page.locator('[data-case-select]').selectOption('theatre');
    await page.locator('[data-route="reed-channel"]').waitFor({ state: 'detached' });
    await page.locator('[data-case-select]').selectOption('escort');
    await gear.waitFor();
    assert.match(await dispatch.innerText(), /芦花水汊/);
    await page.locator('[data-route-equip]').click();
    await page.waitForFunction(() => document.querySelector('[data-route-gear]')?.textContent.includes('已穿戴'));
    assert.equal((await guest(page)).save.trip, null);
    assert.equal((await guest(page)).save.equipment.charm, 'river-knot');

    const witness = availableLeads(hero).find(row => row.kind === 'witness');
    assert.ok(witness);
    assert.equal(await mode.innerText(), '赴旧约 · 1');
    await mode.click();
    await leads.selectOption(witness.id);
    assert.equal(await leads.locator('optgroup').count(), 2);
    assert.match(await leads.locator('option:checked').innerText(), /补取口供/);
    assert.ok(!(await page.locator('.jh-dispatch').innerText()).includes(OBJECTIVE_CONTENT[witness.routeId].protectedText));
    await tab('江湖志').click();
    await tab('客栈').click();
    assert.equal(await leads.inputValue(), witness.id);
    await oneScreen(page, '补取口供');
    const sibling = await context.newPage();
    await sibling.goto(new URL('/jianghu/', base).href);
    await sibling.locator('[data-lead-mode]').click();
    await sibling.locator('[data-lead-select]').selectOption(witness.id);
    await sibling.locator('[data-dispatch]').click();
    await sibling.locator('[data-journey-phase]').waitFor();
    const { trip } = (await guest(page)).save;
    assert.equal(trip.leadId, witness.id);
    assert.equal(trip.routeId, 'reed-channel');
    assert.equal(trip.equipment.charm, 'river-knot');

    await playTrip(sibling);
    await sibling.locator('[data-prepare]').click();
    await sibling.locator('[data-dispatch]').waitFor();
    await sibling.close();
    await dispatch.waitFor();
    assert.equal(await mode.getAttribute('aria-pressed'), 'false');
    assert.equal(await leads.count(), 0);
    assert.equal((await guest(page)).save.trip, null);
    assert.ok((await guest(page)).save.testimonies.includes('reed-channel'));
    await load({ ...hero, testimonies: ['reed-channel'] });
    assert.equal(await mode.innerText(), '旧案复盘');
    await mode.click();
    assert.equal(await gear.count(), 0);
    assert.equal(await leads.locator('optgroup').count(), 1);
    assert.match(await dispatch.innerText(), /复盘 · /);
    await dispatch.click();
    await page.locator('[data-journey-phase="proof"]').waitFor();

    const theatre = act(hero, { type: 'switchCase', caseId: 'theatre' });
    theatre.clues = getCase(theatre).clues.slice(0, 5).map(row => row.id);
    await load(theatre);
    assert.match(await gear.innerText(), /护下七人原联/);
    assert.match(await gear.locator('[data-route-move]').innerText(), /第 2 回合用「架招听劲」/);
    assert.match(await gear.innerText(), /换下船家短褂/);
    await region.selectOption('theatre-backstage');
    await page.locator('[data-route="theatre-drum-loft"]').click();
    assert.match(await gear.innerText(), /山铃坠.*未持有/);
    assert.match(await gear.locator('[data-route-move]').innerText(), /首回合用「架招听劲」/);
    assert.equal(await page.locator('[data-route-equip]').count(), 0);
    await mode.click();
    await leads.selectOption(PROOFS.find(row => row.routeId === 'theatre-drum-loft').id);
    assert.equal(await gear.count(), 0);

    const closed = { ...hero, clues: CLUES.map(row => row.id), endingId: 'open-granary', endings: ['open-granary'] };
    await load(closed);
    await mode.click();
    await leads.selectOption('first-winter-cart');
    assert.equal(await gear.count(), 0, 'the epilogue at the same ferry has no fight');
    assert.deepEqual(errors, []);
    return viewport.width + '×' + viewport.height + ' 选路、换装、补访及复盘通过';
  } finally { await context.close(); }
}

export async function routePreparationBrowser(browser, base) {
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname));
  return Promise.all([{ width: 1280, height: 720 }, { width: 360, height: 740 }].map(viewport => play(browser, base, viewport)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const browser = await chromium.launch();
  try { console.log((await routePreparationBrowser(browser, process.env.GAME_BASE_URL || 'http://127.0.0.1:7100/')).join('\n')); }
  finally { await browser.close(); }
}
