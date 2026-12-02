import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { act, CLUES, ENCOUNTERS, ENDINGS, ITEMS, journeyView, validSave } from '../../../shared/jianghu/index.js';
import { chooseAutoMove } from '../../../shared/jianghu/auto-combat.js';

function layoutSaves() {
  let hero = act(null, { type: 'create', sectId: 'sword' });
  const states = { enroll: null, inn: hero };
  for (const [index, clue] of CLUES.entries()) {
    if (index === 7) states.routes = hero;
    const tripId = 'layout-' + index;
    hero = act(hero, { type: 'dispatch', routeId: clue.routeId }, { now: 0, seed: 29 + index, tripId });
    while (hero.trip) {
      const view = journeyView(hero);
      if (view.phase === 'event' && (!states.event || view.choices.length >= 3)) states.event = hero;
      if (view.phase === 'combat' && view.combat.round > 1) states.combat = hero;
      if (view.phase === 'clue') states.clue = hero;
      const choiceId = chooseAutoMove(view) || view.choices.find(c => !c.disabled).id;
      hero = act(hero, { type:'choose', tripId, step:view.step, choiceId }, { now:0 });
    }
    if (index === 2) states.report = hero;
    if (index === CLUES.length - 1) states.ending = hero;
    if (hero.lastReport.itemId) hero = act(hero, { type:'equip', itemId:hero.lastReport.itemId });
    hero = act(hero, { type:'readReport', tripId });
  }
  const full = { ...hero, inventory:ITEMS.filter(it => !it.sectId || it.sectId === hero.sectId).map(it => it.id),
    encounters:ENCOUNTERS.map(it => it.id), endings:ENDINGS.map(it => it.id) };
  states.bag = states.journal = full;
  for (const save of Object.values(states)) if (save) assert.ok(validSave(save));
  return states;
}

export async function loadSave(page, entry) {
  await page.evaluate(save => new Promise((resolve, reject) => {
    const open = indexedDB.open('gejian-jianghu', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('records');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('records', 'readwrite');
      const store = tx.objectStore('records');
      if (save) store.put({save, revision:1}, 'guest');
      else store.delete('guest');
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
  }), entry);
  await page.reload();
  await page.locator(entry ? '.jh-tabs' : '.jh-enroll').waitFor();
}

async function inspectRecords(page, state, save) {
  if (state === 'ending') {
    const openLog = page.getByRole('button', {name:'沿途经过与交手详情'});
    await openLog.click();
    const dialog = page.getByRole('dialog', {name:'沿途经过与交手详情'});
    const next = dialog.getByRole('button', {name:'下一页'});
    const text = [];
    for (let i = 0; i < save.lastReport.lines.length; i++) {
      text.push(...await dialog.locator('li').allTextContents());
      if (!await next.count() || await next.isDisabled()) break;
      await next.click();
    }
    assert.deepEqual(text, save.lastReport.lines);
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    assert.equal(await openLog.evaluate(el => document.activeElement === el), true);
  }
  if (state === 'bag') {
    const pack = page.locator('.jh-pack');
    const prev = pack.getByRole('button', {name:'上一页'});
    const next = pack.getByRole('button', {name:'下一页'});
    for (let i = 0; i < save.inventory.length && await prev.count() && await prev.isEnabled(); i++) await prev.click();
    const found = new Set();
    for (let i = 0; i < save.inventory.length; i++) {
      for (const name of await pack.locator('.jh-item strong').allTextContents()) found.add(name);
      if (!await next.count() || await next.isDisabled()) break;
      await next.click();
    }
    assert.equal(found.size, save.inventory.length);
    await pack.locator('.jh-item').last().click();
    await page.locator('.jh-detail .jh-primary').scrollIntoViewIfNeeded();
    await page.getByRole('button', {name:'本门武学', exact:true}).click();
    assert.equal(await page.locator('.jh-school-sheet .jh-techniques li').count(), 2);
  }
  if (state === 'journal') {
    const latest = ENCOUNTERS.at(-1);
    await page.getByRole('button', {name:'沿途奇遇', exact:true}).click();
    await page.locator('.jh-journal-view select').selectOption(latest.chapterId);
    const next = page.getByRole('button', {name:'下一页'});
    for (let i = 0; i < ENCOUNTERS.length && await next.isEnabled(); i++) await next.click();
    const record = page.getByText(latest.name, {exact:true});
    await record.click();
    await page.getByText(latest.description, {exact:true}).waitFor();
  }
}

export async function jianghuLayout(browser, base, { measureOnly = false, shots = '' } = {}) {
  assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(base).hostname));
  const saves = layoutSaves();
  const viewports = [[1366,768], [1280,720], [1024,768], [820,680], [768,1024], [390,844], [375,812], [360,740], [320,640]];
  return Promise.all(viewports.map(async ([width,height]) => {
    const mobile = width <= 768;
    const compactPhone = width === 320;
    const context = await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,reducedMotion:'reduce'});
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await page.route('**/api/auth/me', route => route.fulfill({json:{user:null}}));
    const results = {};
    try {
      await page.goto(new URL('/jianghu/', base).href);
      for (const [state, save] of Object.entries(saves)) {
        await loadSave(page, save);
        if (state === 'bag' || state === 'journal') {
          await page.getByRole('button', {name:state === 'bag' ? '行囊' : '江湖志',exact:true}).click();
        }
        const selector = {
          enroll:'.jh-enroll .jh-primary', inn:'[data-dispatch]', routes:'[data-dispatch]',
          event:'[data-choice]', clue:'[data-choice]', combat:'[data-auto-combat], [data-choice]',
          report:'.jh-report button', ending:'.jh-report button', bag:'.jh-inventory button:visible, .jh-detail .jh-primary', journal:'.jh-ending :is(h2, h3)'
        }[state];
        const controls = page.locator(selector);
        await controls.first().waitFor();
        await page.evaluate(async () => { await document.fonts.ready; scrollTo(0,0); });
        const metrics = await page.evaluate(() => ({height:document.documentElement.scrollHeight,width:document.documentElement.scrollWidth}));
        results[state] = metrics.height - height;
        if (shots && ['routes','combat','ending','bag','journal'].includes(state) && [1280,390].includes(width)) {
          await page.screenshot({path:shots+'-'+width+'-'+state+'.png',animations:'disabled'});
        }
        if (!measureOnly) {
          assert.ok(metrics.width <= width + 1, width+'px '+state+' horizontal overflow');
          if (!compactPhone) assert.ok(metrics.height <= height + 2, width+'×'+height+' '+state+' needs '+(metrics.height-height)+'px page scroll');
          for (const control of await controls.all()) {
            if (compactPhone) await control.scrollIntoViewIfNeeded();
            const accessible = await control.evaluate(el => {
              const r = el.getBoundingClientRect();
              const target = document.elementFromPoint(r.left + r.width/2, r.top + r.height/2);
              return r.top >= -1 && r.bottom <= innerHeight + 2 && el.contains(target);
            });
            assert.ok(accessible, state+' primary action should be reachable at '+width+'×'+height);
          }
          await inspectRecords(page, state, save);
          if (width === 390 && state === 'enroll') {
            const toggle = page.getByRole('button', { name: '大字模式' });
            const fontSize = () => page.locator('.jh-caption p').evaluate(p => parseFloat(getComputedStyle(p).fontSize));
            const standard = await fontSize();
            await toggle.click();
            await page.waitForFunction(size => parseFloat(getComputedStyle(document.querySelector('.jh-caption p')).fontSize) >= size * 1.19, standard);
            await page.reload();
            assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
            assert.ok(await fontSize() >= standard * 1.19, 'large text persists after reload');
            await toggle.click();
            await page.waitForFunction(size => parseFloat(getComputedStyle(document.querySelector('.jh-caption p')).fontSize) === size, standard);
          }
        }
      }
      return width+'×'+height+' '+JSON.stringify(results);
    } finally { await context.close(); }
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch();
  try {
    console.log((await jianghuLayout(browser, process.env.GAME_BASE_URL || 'http://127.0.0.1:7100/', {
      measureOnly:process.argv.includes('--measure'), shots:process.env.JIANGHU_LAYOUT_SHOTS || ''
    })).join('\n'));
  } finally { await browser.close(); }
}
