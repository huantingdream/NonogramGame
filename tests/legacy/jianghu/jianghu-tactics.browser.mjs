import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { guest } from './jianghu-cases.browser.mjs';
import { playTrip } from './jianghu.browser.mjs';

const base = process.env.GAME_BASE_URL || 'http://127.0.0.1:7100/';

async function playWitness(browser, width, height) {
  const mobile = width === 360;
  const context = await browser.newContext({ viewport: {width, height},
    isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce', colorScheme: mobile ? 'dark' : 'light' });
  const page = await context.newPage();
  page.setDefaultTimeout(8500);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const scene = page.locator('[data-journey-phase]'), report = page.locator('.jh-report'), guide = page.locator('[data-move-guide][open]');
  const dispatch = page.locator('[data-dispatch]'), openGuide = page.locator('[data-show-moves]');
  const hp = () => scene.locator('progress').evaluateAll(bars => bars.map(bar => bar.value));
  async function selectCombat() {
    await scene.locator('[data-choice]:enabled').first().click();
    await page.locator('[data-journey-phase="combat"]').waitFor();
  }
  async function takeShot(name) {
    if (process.env.JIANGHU_TACTICS_SHOTS && width !== 820) await page.screenshot({
      path: process.env.JIANGHU_TACTICS_SHOTS + '-' + (mobile ? 'mobile' : 'desktop') + '-' + name + '.png', animations:'disabled'
    });
  }
  try {
    await page.goto(base);
    await page.getByRole('link', {name:'初入江湖'}).click();
    await page.getByRole('button', {name:'拜入青萍剑馆'}).click();
    for (const route of ['first-crossing', 'ferry-market']) {
      await page.locator('[data-route="' + route + '"][aria-pressed="true"]').waitFor();
      await dispatch.click();
      await playTrip(page);
      if (route === 'first-crossing') {
        await report.locator('[data-report-equip]').click();
        await report.locator('[data-report-equip]:disabled').waitFor();
      }
      await report.locator('[data-prepare]').click();
    }
    await page.locator('[data-route="reed-channel"][aria-pressed="true"]').waitFor();
    await dispatch.click();
    await selectCombat();
    assert.ok(await scene.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 2));
    const guard = scene.locator('[data-choice="guard"]');
    const step = await scene.getAttribute('data-step');
    const start = await hp();
    const summary = await guard.locator('small').innerText();
    const amounts = summary.match(/伤敌 (\d+) · (?:受伤 (\d+)|自身无伤)/);
    assert.ok(amounts, summary);
    await scene.locator('[data-auto-combat]').click();
    await openGuide.click();
    await guide.waitFor();
    assert.equal(await scene.locator('[data-auto-combat]').getAttribute('aria-pressed'), 'false');
    assert.equal(await guide.locator('[data-guide-move]').count(), 3);
    assert.match(await guide.locator('[data-guide-move="guard"]').innerText(), /保住渡船 · 会失守/);
    assert.match(await guide.locator('[data-guide-move="strike"]').innerText(), /保住渡船 · 可保全/);
    assert.ok((await guide.locator('[data-guide-move="guard"]').innerText()).includes(summary));
    await page.keyboard.press('2');
    assert.equal(await scene.getAttribute('data-step'), step);
    assert.ok(await guide.evaluate(el => el.matches(':modal') && el.contains(document.activeElement) && el.getBoundingClientRect().bottom <= innerHeight));
    await takeShot('guide');
    if (mobile) await guide.getByRole('button',{name:'关闭拆招'}).tap();
    else await page.keyboard.press('Escape');
    await guide.waitFor({state:'hidden'});
    assert.ok(await openGuide.evaluate(el => document.activeElement === el));
    if (mobile) await guard.tap();
    else {
      await page.keyboard.press('Shift+2');
      assert.equal(await scene.getAttribute('data-step'), step);
      await page.keyboard.press('2');
    }
    await scene.locator('[data-objective="lost"]').waitFor();
    const end = await hp();
    assert.deepEqual([start[1] - end[1], start[0] - end[0]], [Number(amounts[1]), Number(amounts[2] || 0)]);
    await playTrip(page,'silver-cart');
    const before = (await guest(page)).save;
    assert.ok(before.clues.includes('axle-mark') && !before.testimonies.includes('reed-channel'));
    assert.ok(await report.locator('[data-prepare]').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight + 1));
    await report.locator('[data-witness-prepare]').click();
    const select = page.locator('[data-lead-select]');
    assert.equal(await select.inputValue(), 'witness-reed-channel');
    await page.getByRole('button',{name:'行囊',exact:true}).click();
    await page.getByRole('button',{name:'客栈',exact:true}).click();
    assert.equal(await select.inputValue(), 'witness-reed-channel');
    await takeShot('invitation');
    await dispatch.click();
    await selectCombat();
    await scene.locator('[data-choice="strike"]').click();
    await scene.locator('[data-objective="saved"]').waitFor();
    await playTrip(page);
    await report.getByRole('heading',{name:/补得旁证/}).waitFor();
    const done = (await guest(page)).save;
    assert.deepEqual(done.clues, before.clues);
    assert.equal(done.testimonies.filter(id => id === 'reed-channel').length, 1);
    await page.reload();
    await report.waitFor();
    assert.deepEqual((await guest(page)).save, done);
    await report.locator('[data-prepare]').click();
    await page.locator('[data-lead-mode]').click();
    assert.equal(await select.locator('option[value="witness-reed-channel"]').count(), 0);
    assert.deepEqual(errors, []);
    return width + '×' + height + (mobile ? ' 触屏' : ' 键盘') + ' · 招式试算吻合实战，补访后仅记一份口供';
  } catch (error) {
    const state = await page.evaluate(() => ({
      phase: document.querySelector('[data-journey-phase]')?.dataset.journeyPhase,
      step: document.querySelector('[data-journey-phase]')?.dataset.step,
      objective: document.querySelector('[data-objective]')?.dataset.objective,
      focused: document.activeElement?.outerHTML.slice(0, 180),
      guardKey: document.querySelector('[data-choice="guard"]')?.getAttribute('aria-keyshortcuts'),
      modal: document.querySelector('dialog[open]')?.className,
    }));
    throw new Error(width + '×' + height + ' ' + JSON.stringify(state) + '\n' + error.message, {cause:error});
  } finally { await context.close(); }
}

const browser = await chromium.launch();
try { console.log((await Promise.all([[1280,720],[820,680],[360,740]].map(([w,h]) => playWitness(browser,w,h)))).join('\n')); }
finally { await browser.close(); }
