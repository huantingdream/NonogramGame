import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { act, ENCOUNTERS, journeyView } from '../../../shared/jianghu/index.js';
import { guest } from './jianghu-cases.browser.mjs';
import { playTrip } from './jianghu.browser.mjs';
import { loadSave } from './jianghu-layout.browser.mjs';

const live = process.argv.includes('--public');
const base = process.env.GAME_BASE_URL || (live ? 'https://games.huantingdream.site/' : 'http://127.0.0.1:7100/');
if (!live) assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname));
const manualSelector = 'dialog[data-first-manual][open]';

async function fits(page, control, label) {
  await control.waitFor();
  await page.evaluate(async () => { await document.fonts.ready; window.scrollTo(0, 0); });
  const bounds = await control.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const point = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return {top:rect.top, bottom:rect.bottom, height:innerHeight, reachable:el.contains(point),
      pageWidth:document.documentElement.scrollWidth, width:innerWidth};
  });
  assert.ok(bounds.top >= -1 && bounds.bottom <= bounds.height + 2 && bounds.reachable && bounds.pageWidth <= bounds.width + 1,
    label + ' ' + JSON.stringify(bounds));
}

async function shoot(page, device, name) {
  if (process.env.JIANGHU_GUIDE_SHOTS) await page.screenshot({
    path:process.env.JIANGHU_GUIDE_SHOTS + '-' + device + '-' + name + '.png', animations:'disabled', scale:'css'
  });
}

async function tour(browser, mobile) {
  const device = mobile ? 'mobile' : 'desktop';
  const context = await browser.newContext({viewport:mobile ? {width:360,height:740} : {width:1280,height:720},
    isMobile:mobile, hasTouch:mobile, colorScheme:mobile?'dark':'light', reducedMotion:'reduce'});
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const faults = [];
  page.on('pageerror', error => faults.push(error.message));
  const manual = page.locator(manualSelector), open = page.locator('[data-first-manual-open]');
  const hints = page.locator('[data-first-hint]'), hint = id => page.locator('[data-first-hint="'+id+'"]');
  const scene = page.locator('[data-journey-phase]'), dispatch = page.locator('[data-dispatch]');
  const report = page.locator('.jh-report'), prepare = report.locator('[data-prepare]');
  const firstAction = scene.locator('[data-choice]:enabled').first();
  const join = page.getByRole('button',{name:'拜入青萍剑馆'});
  async function closeBook() {
    if (mobile) await manual.locator('[data-first-back]').tap();
    else await page.keyboard.press('Escape');
    await manual.waitFor({state:'hidden'});
  }
  async function meet(fight) {
    await scene.locator('[data-choice]:enabled').first().waitFor();
    const {save} = await guest(page);
    const event = ENCOUNTERS.find(row => row.id === save.trip.encounterId);
    const enabled = await scene.locator('[data-choice]:enabled').evaluateAll(list => list.map(el => el.dataset.choice));
    const choice = event.choices.find(option => enabled.includes(option.id) && (option.approach === 'duel') === fight);
    await scene.locator('[data-choice="'+(choice?.id || enabled[0])+'"]').click();
    await page.waitForFunction(() => document.querySelector('[data-journey-phase]')?.dataset.journeyPhase !== 'event');
  }
  async function firstFight() {
    const auto = scene.locator('[data-auto-combat]');
    await hint('combat').waitFor();
    await fits(page, auto, device+' 初次出招');
    await fits(page, scene.locator('[data-choice="retreat"]'), device+' 最后一项出招');
    await auto.click();
    await open.click();
    await manual.locator('[data-first-page="combat"]').waitFor();
    await page.waitForFunction(() => document.querySelector('[data-auto-combat]')?.getAttribute('aria-pressed') === 'false');
    const snapshot = await guest(page);
    await page.keyboard.press('1');
    await page.waitForTimeout(850); // Longer than an auto-combat turn.
    assert.deepEqual(await guest(page), snapshot, 'opening or reading help must never spend a turn');
    await shoot(page, device, 'combat-help');
    await closeBook();
    assert.equal(await auto.getAttribute('aria-pressed'),'false');
    await auto.click();
    const result = page.locator('dialog[data-battle-result="victory"][open]');
    await result.waitFor({timeout:17000});
    assert.equal(await manual.count(), 0);
    await result.locator('[data-battle-continue]').click();
    await result.waitFor({state:'hidden'});
  }
  try {
    // The desktop fixture chooses a real random encounter which offers a duel. Public smoke uses the live draw.
    if (!live && !mobile) await page.addInitScript(() => {
      const draw = crypto.getRandomValues.bind(crypto);
      crypto.getRandomValues = value => value instanceof Uint32Array && value.length===1 ? value.fill(0) : draw(value);
    });
    await page.goto(base);
    await page.getByRole('link',{name:'初入江湖'}).click();
    await hint('enroll').waitFor();
    await fits(page, join, device+' 拜师');
    await shoot(page, device, 'enroll');
    await open.click();
    await manual.locator('[data-first-page="enroll"]').waitFor();
    await manual.locator('[data-first-next]').click();
    await manual.locator('[data-first-page="dispatch"]').waitFor();
    await manual.getByRole('combobox',{name:'手册目录'}).selectOption({index:6});
    await manual.locator('[data-first-page="report"]').waitFor();
    assert.ok(await manual.locator('[data-first-next]').isDisabled());
    await closeBook();
    assert.equal((await guest(page))?.save ?? null, null);
    await join.click();
    await hint('dispatch').waitFor();
    await fits(page, dispatch, device+' 出发');
    await hint('dispatch').locator('[data-first-skip]').click();
    await hints.waitFor({state:'hidden'});
    await page.reload();
    await dispatch.waitFor();
    assert.equal(await hints.count(), 0);
    await dispatch.click();
    await firstAction.waitFor();
    assert.equal(await hints.count(), 0, 'skip persists through a real change of phase');
    const paused = await guest(page);
    await open.click();
    await manual.locator('[data-first-page="event"]').waitFor();
    await manual.locator('[data-first-resume]').click();
    await manual.waitFor({state:'hidden'});
    await hint('event').waitFor();
    assert.deepEqual(await guest(page), paused);
    await page.reload();
    await hint('event').waitFor();
    await fits(page, firstAction, device+' 奇遇');
    await meet(!mobile);
    let fought = (await scene.getAttribute('data-journey-phase')) === 'combat';
    if (fought) await firstFight();
    await hint('clue').waitFor();
    await fits(page, firstAction, device+' 取证');
    await firstAction.click();
    await hint('report').waitFor();
    await fits(page, prepare, device+' 首趟战报');
    await shoot(page, device, 'report');
    await report.locator('[data-report-equip]').click();
    await report.locator('[data-report-equip]:disabled').waitFor();
    await prepare.click();
    await dispatch.waitFor();
    assert.equal(await hints.count(), 0);
    const completed = await guest(page);
    assert.deepEqual(completed.save.clues, ['charred-seal']);
    assert.equal(completed.save.equipment.armor, 'boat-vest');
    await page.getByRole('button', {name:'江湖志',exact:true}).click();
    await page.getByRole('button', {name:'回看完整战报'}).click();
    await report.waitFor();
    assert.equal(await hints.count(), 0, 'rereading a finished first report must stay quiet');
    await open.click();
    await manual.waitFor();
    assert.equal(await manual.locator('[data-first-resume]').count(), 0);
    await closeBook();
    assert.deepEqual(await guest(page), completed);
    await prepare.click();
    // A peaceful first trip still introduces combat when it actually first occurs.
    for (let trip=2; !fought && trip<=3; trip++) {
      await dispatch.click();
      await meet(false);
      fought = (await scene.getAttribute('data-journey-phase')) === 'combat';
      if (fought) await firstFight();
      else {
        await playTrip(page);
        await prepare.click();
      }
    }
    assert.ok(fought);
    assert.deepEqual(faults, []);
    return device+' · 真实首趟、随行开关、手册、首次交手、结算与旧报通过';
  } finally { await context.close(); }
}

async function accountPreferences(browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  let uid = null;
  const gamingActions = [];
  await context.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const json = path === '/api/auth/me' ? {user:uid && {uid,displayName:'侠客',email:'guide@example.test'}} :
      path === '/api/me/jianghu' ? {accountId:uid,save:null,revision:0} : {};
    if (route.request().method() !== 'GET') gamingActions.push(path);
    await route.fulfill({json});
  });
  const hints = page.locator('[data-first-hint="enroll"]');
  const enroll = page.getByRole('button',{name:'拜入青萍剑馆'});
  try {
    await page.goto(new URL('/jianghu/',base).href);
    await hints.locator('[data-first-skip]').click();
    for (const [account, visible] of [['guide-a',true], ['guide-b',true], ['guide-a',false], [null,false]]) {
      uid=account;
      await page.reload();
      await enroll.waitFor();
      assert.equal(await hints.isVisible(), visible, 'stored guide preference for '+account);
      if (account==='guide-a' && visible) await hints.locator('[data-first-skip]').click();
    }
    assert.deepEqual(gamingActions, []);
    return '游客和两个账号的引导偏好隔离，无游戏写入';
  } finally { await context.close(); }
}

async function firstRetreat(browser) {
  const context = await browser.newContext({viewport:{width:360,height:740},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  const page = await context.newPage();
  await context.route('**/api/auth/me', route => route.fulfill({json:{user:null}}));
  try {
    const fresh = act(null, {type:'create',sectId:'sword'});
    const trip = act(fresh, {type:'dispatch',routeId:'first-crossing'}, {now:0,tripId:'guide-retry',seed:0});
    const event = ENCOUNTERS.find(row => row.id === trip.trip.encounterId);
    const duel = event.choices.find(row => row.approach === 'duel');
    const fight = act(trip, {type:'choose',tripId:trip.trip.id,step:journeyView(trip).step,choiceId:duel.id});
    await page.goto(new URL('/jianghu/',base).href);
    await loadSave(page, fight);
    await page.locator('[data-first-hint="combat"]').waitFor();
    await page.locator('[data-choice="retreat"]').click();
    await page.locator('dialog[data-battle-result="retreat"] [data-battle-continue]').click();
    await page.locator('[data-first-hint="report"]').waitFor();
    const returned = (await guest(page)).save;
    assert.equal(returned.lastReport.won,false);
    assert.deepEqual(returned.clues,[]);
    await page.locator('[data-prepare]').click();
    await page.locator('[data-first-hint="dispatch"]').waitFor();
    assert.equal(await page.locator('[data-route="first-crossing"]').getAttribute('aria-pressed'),'true');

    // Two peaceful reports and no equipment changes leave this first fight winnable,
    // but ten deliberate guards eventually lead to the separate return scene.
    let save = fresh;
    for (const [routeId,seed] of [['first-crossing',1],['ferry-market',6]]) {
      save = act(save,{type:'dispatch',routeId},{now:100,tripId:'late-'+seed,seed});
      while (save.trip) {
        const view=journeyView(save);
        assert.notEqual(view.phase,'combat');
        save=act(save,{type:'choose',tripId:save.trip.id,step:view.step,choiceId:view.choices.find(c=>!c.disabled).id},{now:100});
      }
    }
    // The sword school's mooring decision produces a long three-sentence account
    // just as both the witness objective and first-combat instructions appear.
    save=act(save,{type:'dispatch',routeId:'reed-channel'},{now:100,tripId:'late-fight',seed:0});
    await loadSave(page,save);
    await page.locator('[data-choice="sword-mooring"]').tap();
    const scene=page.locator('[data-journey-phase="combat"]'), receipt=page.locator('dialog[data-battle-result="defeat"][open]');
    await page.locator('[data-first-hint="combat"]').waitFor();
    await scene.locator('[data-objective="pending"]').filter({hasText:'保住渡船'}).waitFor();
    const recap=scene.locator('details').filter({hasText:'刚才的经过'});
    assert.equal(await recap.getAttribute('open'),null);
    await recap.locator('summary').tap();
    assert.match(await recap.locator('p').innerText(),/你用剑柄敲了敲桩头.*小满探头就抓住了你的手/);
    await recap.locator('summary').tap();
    const lastMove=scene.locator('[data-choice]').last();
    assert.equal(await lastMove.getAttribute('data-choice'),'retreat');
    await fits(page,lastMove,'360×740 水汊首次交手末项');
    const pageHeight=await page.evaluate(() => document.documentElement.scrollHeight);
    assert.ok(pageHeight<=742,'360×740 水汊首次交手页高 '+pageHeight);
    for (let round=0;round<10;round++) {
      const step=await scene.getAttribute('data-step');
      await scene.locator('[data-choice="guard"]').click();
      await page.waitForFunction(previous => document.querySelector('dialog[data-battle-result][open]') ||
        document.querySelector('[data-journey-phase="combat"]')?.dataset.step !== previous,step);
      if (await receipt.isVisible()) break;
    }
    await receipt.waitFor();
    assert.equal(await page.locator('[data-first-hint]').count(),0);
    await page.keyboard.press('Escape');
    await page.locator('[data-first-hint="return"]').waitFor();
    await page.locator('[data-choice="return"]').click();
    await page.locator('.jh-report').waitFor();
    assert.equal(await page.locator('[data-first-hint]').count(),0);
    return '360×740 水汊首战页高 '+pageHeight+'px，长摘要可展开，撤回和十回合后的返程均可操作';
  } finally { await context.close(); }
}

const browser = await chromium.launch();
try {
  const checks = [tour(browser,false), tour(browser,true)];
  if (!live) checks.push(accountPreferences(browser), firstRetreat(browser));
  console.log((await Promise.all(checks)).join('\n'));
} finally { await browser.close(); }
