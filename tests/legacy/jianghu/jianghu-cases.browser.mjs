import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { SECTS } from '../../../shared/jianghu/index.js';
import { PROOFS, THEATRE_CLUES, THEATRE_ENDINGS } from '../../../shared/jianghu/case-content.js';
import { playTrip } from './jianghu.browser.mjs';

const sceneSelector = '[data-journey-phase]';
const phase = name => '[data-journey-phase="' + name + '"]';
const receipt = 'dialog[data-battle-result][open]';
const choice = id => '[data-choice="' + id + '"]';

export function guest(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('gejian-jianghu', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('records');
      const row = tx.objectStore('records').get('guest');
      tx.oncomplete = () => { db.close(); resolve(row.result); };
      tx.onerror = () => reject(tx.error);
    };
  }));
}

async function checkViewport(page, label) {
  const over = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth,
    document.documentElement.scrollHeight - innerHeight]);
  assert.ok(over[0] <= 1 && over[1] <= 2, label + ' scroll overflow ' + over);
}

async function playCase(browser, base, sect, { width, height, auto, ending, screenshots }) {
  const context = await browser.newContext({viewport:{width,height}, isMobile:width < 500, hasTouch:width < 500, reducedMotion:'reduce'});
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const proofScene = page.locator(phase('proof'));
  const report = page.locator('.jh-report');
  const takeShot = async name => {
    if (screenshots) await page.screenshot({path:screenshots + '-' + name + '.png',animations:'disabled',scale:'css'});
  };
  try {
    await page.goto(base);
    await page.getByRole('link',{name:'初入江湖'}).click();
    await page.getByRole('group',{name:'选择门派'}).getByRole('button',{name:new RegExp(sect.name)}).click();
    await page.getByRole('button',{name:'拜入'+sect.name}).click();
    await page.locator('[data-dispatch]').click();
    await playTrip(page);
    await report.locator('[data-report-equip]').click();
    await page.waitForFunction(() => document.querySelector('[data-report-equip]')?.disabled && document.querySelector('[data-report-equip]').textContent.includes('已穿戴'));
    assert.equal((await guest(page)).save.equipment.armor,'boat-vest');
    await report.locator('[data-prepare]').click();

    if (width < 1152) await page.locator('.jh-hero-trigger').click();
    await page.locator('[data-training-open]:visible').click();
    const training = page.locator('[data-training]');
    await training.waitFor();
    assert.equal(await training.locator('[data-talent]').count(), 6);
    await training.locator('[data-talent]').first().click();
    await training.locator('[data-talent-toggle]').click();
    await checkViewport(page, 'training');
    await takeShot('training');
    await training.locator('[data-training-save]').click();
    await training.waitFor({state:'hidden'});
    assert.equal((await guest(page)).save.talents.length, 1);
    const switcher = page.locator('[data-case-select]');
    await switcher.selectOption('theatre');
    await page.getByRole('heading',{name:'戏楼双影',exact:true}).waitFor();
    let combatCount = 0;
    for (const [index, clue] of THEATRE_CLUES.entries()) {
      const proof = PROOFS.find(row => row.clueId === clue.id);
      await page.locator('[data-dispatch]').click();
      await page.locator(sceneSelector).waitFor();
      if (index===0 && screenshots) {
        await page.locator('.jh-stage img').evaluate(img => img.decode());
        await takeShot('theatre');
      }
      for (let step=0; step<25; step++) {
        if (await report.isVisible()) break;
        const scene = page.locator(sceneSelector);
        const state = await scene.getAttribute('data-journey-phase');
        if (state === 'combat' && auto) {
          combatCount++;
          await scene.locator('[data-auto-combat]').click();
          const result = page.locator(receipt);
          await result.waitFor({timeout:17000});
          assert.equal(await result.getAttribute('data-battle-result'),'victory');
          await result.locator('[data-battle-continue]').click();
          await result.waitFor({state:'hidden'});
          continue;
        }
        let action = scene.locator('[data-choice]:enabled').first();
        if (state === 'proof') {
          assert.ok(proof);
          assert.equal(await proofScene.locator('[data-evidence]').count(),2);
          assert.equal(await proofScene.locator('[data-suggested]').count(),0);
          await proofScene.locator('[data-evidence]').last().click();
          await proofScene.locator('[data-witness]').click();
          await proofScene.getByRole('heading',{name:'证人口供'}).waitFor();
          await checkViewport(page, 'inspection');
          if (index===1) {
            const witness = await proofScene.locator('.jh-proof-notes p').first().innerText();
            const before = await guest(page);
            await page.goto(new URL('/#minesweeper',base).href);
            await page.locator('.mine-cell').first().click();
            await page.getByRole('link',{name:'返回格间游戏大厅'}).click();
            await page.locator('[data-journey-preview]').filter({hasText:proof.name}).waitFor();
            await page.getByRole('link',{name:'接着探案'}).click();
            await proofScene.locator('[data-witness]').click();
            assert.equal(await proofScene.locator('.jh-proof-notes p').first().innerText(), witness);
            assert.deepEqual(await guest(page), before);
            await proofScene.locator(choice(proof.answers.find(a=>!a.correct).id)).click();
            await proofScene.getByRole('heading',{name:'证人的指正'}).waitFor();
            await proofScene.locator(choice('proof-help')).click();
            await proofScene.getByRole('region',{name:'证物与证词'}).filter({hasText:proof.hint}).waitFor();
            assert.equal(await proofScene.locator('[data-suggested]').getAttribute('data-choice'), proof.answers.find(a=>a.correct).id);
            await takeShot('evidence');
          }
          action = proofScene.locator(choice(proof.answers.find(a=>a.correct).id));
        } else if (state === 'combat') {
          combatCount++;
          const heavy = (await scene.locator('.jh-duel-read').innerText()).includes('重击');
          action = await scene.locator(choice('skill')+':enabled').count() ? scene.locator(choice('skill')) : scene.locator(choice(heavy?'guard':'strike'));
        } else if (state==='clue' && index===THEATRE_CLUES.length-1) {
          action = scene.locator(choice(ending==='open-payroll'?'read-in-foyer':'escort-to-guild'));
        }
        const oldStep = await scene.getAttribute('data-step');
        await action.click();
        await page.waitForFunction(([s,wasCombat])=>{
          if(document.querySelector('dialog[data-battle-result][open]')) return true;
          const current=document.querySelector('[data-journey-phase]');
          if(wasCombat) return current?.dataset.journeyPhase==='combat' && current.dataset.step!==s;
          return !current || current.dataset.step!==s;
        },[oldStep,state==='combat']);
        if(await page.locator(receipt).isVisible()) {
          await page.locator(receipt+' [data-battle-continue]').click();
          await page.locator(receipt).waitFor({state:'hidden'});
        }
      }
      await report.waitFor();
      const returned=(await guest(page)).save;
      assert.ok(returned.lastReport.won);
      assert.equal(returned.clues.at(-1), clue.id);
      assert.equal(new Set([returned.lastReport,...returned.priorReports].map(r=>r.tripId)).size,1+returned.priorReports.length);
      if (index===THEATRE_CLUES.length-1) {
        assert.equal(returned.endingId,ending);
        await report.getByRole('heading',{name:THEATRE_ENDINGS.find(e=>e.id===ending).name}).waitFor();
      }
      await report.locator('[data-prepare]').click();
      await report.waitFor({state:'hidden'});
    }
    assert.ok(combatCount>0);
    await switcher.selectOption('escort');
    await page.getByRole('heading',{name:'失镖疑云',exact:true}).waitFor();
    assert.deepEqual((await guest(page)).save.clues,['charred-seal']);
    await switcher.selectOption('theatre');
    await page.getByRole('heading',{name:'戏楼双影',exact:true}).waitFor();
    assert.equal((await guest(page)).save.endingId,ending);
    assert.deepEqual(errors,[]);
    return sect.name+' · '+ending+' · 两案切换、六趟三次举证、换装练功、扫雷往返通过';
  } finally {await context.close();}
}

export async function dualCasesBrowser(browser, base, { single=false, screenshots }={}) {
  const players = [
    {width:1280,height:720,auto:true,ending:'open-payroll',screenshots},
    {width:360,height:740,auto:false,ending:'quiet-witness'},
    {width:1152,height:680,auto:true,ending:'quiet-witness'},
  ];
  return Promise.all(SECTS.slice(0,single?1:3).map((s,i)=>playCase(browser,base,s,players[i])));
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const browser=await chromium.launch();
  try {console.log((await dualCasesBrowser(browser,process.env.GAME_BASE_URL||'http://127.0.0.1:7100/',{
    single:process.argv.includes('--single'),screenshots:process.env.JIANGHU_CASE_SHOTS})).join('\n'));}
  finally {await browser.close();}
}
