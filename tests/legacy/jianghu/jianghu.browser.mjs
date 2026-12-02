import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { dismissBattleResult, playAutoCombatTrip, playDefeatTrip, playRetreatTrip } from './jianghu-auto.browser.mjs';
import { EPILOGUES } from '../../../shared/jianghu/case-content.js';

const clues = ['半枚焦镖印', '两张秤单', '芦泥里的车辙', '六只茶碗', '逆向的刀痕', '押镖人的证词', '旧年赈冬簿', '合拢的镖印', '雪落案结'];
const sects = [
  { name:'青萍剑馆', story:'师姐的一剑', width:1360, height:860, decision:'present-ledger', ending:'灯下公簿', exitBattle:playDefeatTrip },
  { name:'长风镖局', story:'反写的平安信', width:360, height:760, decision:'turn-key', ending:'先开仓门', exitBattle:playRetreatTrip },
  { name:'伏虎拳社', story:'迟到的脚夫', width:320, height:700, decision:'witness-deed', ending:'一纸冬契', reloadAtVictory:true }
];

// Play by the options and opponent intentions shown on screen. Never advance a timer.
export async function playTrip(page, ending) {
  const scene = page.locator('[data-journey-phase]');
  await scene.waitFor();
  const phases = [];
  for (let turns = 0; turns < 20; turns++) {
    const phase = await scene.getAttribute('data-journey-phase');
    const step = await scene.getAttribute('data-step');
    phases.push(phase);
    const enabled = scene.locator('[data-choice]:enabled');
    const choices = await enabled.evaluateAll(buttons => buttons.map(b => b.dataset.choice));
    let chosen = choices[0];
    if (ending && choices.includes(ending)) chosen = ending;
    else if (phase === 'combat') {
      const heavy = (await scene.locator('.jh-duel-read').innerText()).includes('蓄力重击');
      chosen = choices.includes('skill') ? 'skill' : heavy ? 'guard' : 'strike';
    }
    assert.ok(chosen);
    await scene.locator('[data-choice="' + chosen + '"]').click();
    await page.waitForFunction(oldStep => document.querySelector('dialog[data-battle-result][open]') ||
      document.querySelector('[data-journey-phase]')?.dataset.step !== oldStep, step);
    if (phase === 'combat' && (!await page.locator('[data-journey-phase="combat"]').count() ||
        await page.locator('dialog[data-battle-result]').isVisible())) {
      await dismissBattleResult(page);
    }
    if (await scene.count() === 0) {
      await page.locator('.jh-report').waitFor();
      return phases;
    }
  }
  throw new Error('An expedition never reached its report.');
}

async function playable(browser, base, sect) {
  const touch = sect.width < 500;
  const context = await browser.newContext({
    viewport: { width: sect.width, height: sect.height }, isMobile: touch, hasTouch: touch,
    colorScheme: sect.width === 320 ? 'dark' : 'light', reducedMotion: touch ? 'reduce' : 'no-preference'
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.clock.setFixedTime(new Date('2026-11-19T12:00:00Z'));
  const report = page.locator('.jh-report');
  const scene = page.locator('[data-journey-phase]');
  const noOverflow = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  try {
    await page.goto(base);
    await page.locator('.lobby-grid').waitFor();
    assert.equal(await page.locator('.lobby-grid a').count(), 15);
    await page.getByRole('link', { name:'初入江湖' }).click();
    await page.getByRole('group', {name:'选择门派'}).getByRole('button', {name:new RegExp(sect.name)}).click();
    await page.getByRole('button', {name:'拜入' + sect.name}).click();
    let fights = 0;
    for (const [index, clue] of clues.entries()) {
      await page.locator('[data-dispatch]').click();
      if (index === 0) {
        await scene.waitFor();
        const options = await scene.locator('[data-choice]').allTextContents();
        assert.ok(await scene.locator('[data-choice]:enabled').count() >= 2, 'a penniless new traveler always has two playable approaches');
        await page.goto(new URL('/#minesweeper', base).href);
        await page.locator('.mine-cell').first().click();
        await page.getByRole('link', {name:'返回格间游戏大厅'}).click();
        await page.getByRole('link', {name:'接着探案'}).click();
        await scene.waitFor();
        assert.deepEqual(await scene.locator('[data-choice]').allTextContents(), options);
        assert.equal(await scene.getAttribute('data-step'), '0');
      }
      if (index === 2 && sect.exitBattle) {
        await sect.exitBattle(page);
        await page.locator('[data-dispatch]').click();
      }
      const phases = index === 2 ? await playAutoCombatTrip(page, sect) : await playTrip(page, sect.decision);
      fights += phases.filter(phase => phase === 'combat').length;
      assert.ok(phases.includes('clue'), 'the main route reached its investigation: '+clue);
      assert.ok((await report.innerText()).includes(index === clues.length - 1 ? sect.ending : clue));
      await noOverflow();
      if (index === 0) {
        await report.getByRole('button', {name:/船家短褂/}).click();
        await page.getByRole('button', {name:'装备船家短褂'}).click();
        await page.getByRole('button', {name:'已装备',exact:true}).waitFor();
        await page.getByRole('button', {name:'客栈',exact:true}).click();
      }
      await report.getByRole('button', {name:/收好战报/}).click();
      await report.waitFor({state:'hidden'});
    }
    assert.ok(fights > 0);
    await page.reload();
    await page.getByRole('button', {name:'江湖志'}).click();
    await page.locator('.jh-ending').getByRole('heading', {name:sect.ending}).waitFor();
    assert.match(await page.locator('main').innerText(), /9\s*\/\s*9\s*条线索/);
    await page.getByRole('button', {name:'同门旧事', exact:true}).click();
    await page.getByRole('heading', {name:sect.story}).waitFor();
    await page.getByRole('button', {name:'我的抉择', exact:true}).click();
    assert.ok(await page.locator('.jh-decisions').innerText());
    await page.getByRole('button', {name:'客栈', exact:true}).click();
    const letter = EPILOGUES.find(row => row.endingId ===
      ({'灯下公簿':'public-ledger','先开仓门':'open-granary','一纸冬契':'winter-pact'})[sect.ending]);
    await page.locator('[data-lead-mode]').click();
    await page.locator('[data-lead-select]').selectOption(letter.id);
    await page.locator('[data-dispatch]').click();
    for (const part of letter.scenes) {
      await scene.getByRole('heading', {name:part.name, exact:true}).waitFor();
      await scene.locator('[data-choice]:enabled').first().click();
    }
    await report.waitFor();
    assert.ok((await report.innerText()).includes(letter.name));
    await report.locator('[data-prepare]').click();
    await report.waitFor({state:'hidden'});
    await page.locator('[data-lead-mode]').click();
    assert.equal(await page.locator('[data-lead-select] option[value="'+letter.id+'"]').count(),0);
    await noOverflow();
    assert.deepEqual(errors, []);
    return sect.name + ' · ' + sect.ending + '：九次即时查案、手动与自动交手、中途续玩及换装通过';
  } finally { await context.close(); }
}

export async function jianghuBrowser(browser, baseURL) {
  assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(baseURL).hostname));
  return Promise.all(sects.map(sect => playable(browser, baseURL, sect)));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch();
  try { console.log((await jianghuBrowser(browser, process.env.GAME_BASE_URL || 'http://127.0.0.1:7100/')).join('\n')); }
  finally { await browser.close(); }
}
