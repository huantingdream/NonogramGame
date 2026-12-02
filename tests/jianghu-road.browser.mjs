import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { act, roadView } from '../shared/jianghu/index.js';

const live = process.argv.includes('--public');
const base = process.env.GAME_BASE_URL || (live ? 'https://games.huantingdream.site/' : 'http://127.0.0.1:7100/');
if (!live) assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(base).hostname));
const adventure = new URL('jianghu/',base).href;
const app = '[data-road-phase]';
const choice = app + ' [data-road-choice]';
const phase = (page, name) => page.locator('[data-road-phase="' + name + '"]');
async function detail(page) {
  return page.evaluate(() => new Promise((resolve,reject) => {
    const open = indexedDB.open('gejian-jianghu',1);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('records');
      const get = tx.objectStore('records').get('guest');
      tx.oncomplete = () => { db.close(); resolve(get.result); };
      tx.onabort = () => reject(tx.error);
    };
  }));
}
async function installFixture(page, save) {
  assert.ok(!live);
  await page.evaluate(save => new Promise((resolve,reject) => {
    const open = indexedDB.open('gejian-jianghu',1);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('records','readwrite');
      tx.objectStore('records').put({save,revision:1},'guest');
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
  }), save);
  await page.reload();
}
async function fits(page, locator, label) {
  await locator.waitFor();
  await page.evaluate(() => window.scrollTo(0,0));
  const box = await locator.evaluate(el => {
    const b=el.getBoundingClientRect();
    return {top:b.top,bottom:b.bottom,w:document.documentElement.scrollWidth, width:innerWidth,height:innerHeight};
  });
  assert.ok(box.top>=0 && box.bottom<=box.height+1 && box.w<=box.width+1,label+' '+JSON.stringify(box));
}
async function shot(page,label) {
  if (process.env.ROAD_SHOTS) await page.screenshot({path:process.env.ROAD_SHOTS+'-'+label+'.png',animations:'disabled'});
}
async function tour(browser,mobile) {
  const context = await browser.newContext({ viewport:mobile ? {width:360,height:740} : {width:1366,height:768},
    hasTouch:mobile, isMobile:mobile, colorScheme:mobile?'dark':'light', reducedMotion:'reduce' });
  const page=await context.newPage(), errors=[];
  page.on('pageerror', e=>errors.push(e.message));
  await page.goto(base);
  await page.locator('.lobby-primary').click();
  await page.locator('[data-fate-draw]').click();
  await page.locator('[data-fate-accept]').waitFor();
  assert.equal(await page.locator('[data-fate-dial]').count(),3);
  assert.equal(await page.locator('[data-fate-stat]').count(),4);
  await fits(page,page.locator('[data-fate-accept]'),'accept');
  await shot(page,mobile?'opening-mobile':'opening-desktop');
  const draft=await detail(page);
  await page.reload(); await page.locator('[data-fate-accept]').waitFor();
  assert.deepEqual(await detail(page),draft);
  await page.locator('[data-fate-draw]').click();
  await page.waitForFunction(() => !document.querySelector('[data-fate-accept]')?.disabled && !!document.querySelector('[data-fate-accept]'));
  await page.locator('[data-fate-accept]').click();
  await phase(page,'event').waitFor();
  await page.getByRole('button',{name:'玩法手册'}).click();
  const manual=page.getByRole('dialog',{name:'随行手册'});
  await manual.getByText('恢复随行指引',{exact:true}).or(manual.getByText('关闭随行指引',{exact:true})).waitFor();
  await manual.getByText('回到江湖').click();
  if(mobile){
    await page.locator('[data-road-open="character"]').click();
    assert.equal(await page.locator('dialog[open] .road-stats dd').count(),4);
    await page.getByRole('button',{name:'关闭',exact:true}).click();
  } else {
    assert.ok(await page.locator('.road-left').isVisible());
    assert.ok(await page.locator('.road-right').isVisible());
  }
  await fits(page,page.locator(choice).last(),'event controls');
  await page.locator('.road-reason summary').click();
  assert.match(await page.locator('.road-reason p').innerText(),/际遇/);
  await page.locator('.road-reason summary').click();
  await shot(page,mobile?'event-mobile':'event-desktop');
  const firstLabel=await page.locator(choice+' strong').first().innerText();
  await page.locator(choice).first().click();
  await phase(page,'result').waitFor();
  await page.locator(app+' [data-road-equip]').click();
  await page.locator(app+' [data-road-equip]:disabled').waitFor();
  const first=await detail(page), firstView=roadView(first.save);
  assert.equal(firstView.log.length,1);
  assert.equal(firstView.log[0].choiceLabel,firstLabel);
  assert.equal(firstView.equipment[firstView.result.reward.slot].id,firstView.result.reward.id);
  await page.goto(new URL('#minesweeper',base).href);
  await page.locator('.mine-cell').first().click();
  assert.ok(await page.locator('.mine-cell.revealed').count()>0);
  await page.goto(base);
  await page.getByRole('link',{name:/查看经过/}).click();
  await phase(page,'result').waitFor();
  assert.deepEqual(await detail(page),first);
  await page.locator(app+' [data-road-next]').click();
  await phase(page,'event').waitFor();
  if (!live && !mobile) {
    // A seeded guest fixture makes at least one manual/automatic fight reproducible.
    await installFixture(page,act(act(null,{type:'drawFate'},{seed:0}),{type:'acceptFate'}));
  }
  let fights=0;
  for(let i=0;i<12;i++){
    const panel=page.locator(app); await panel.waitFor();
    if(await panel.getAttribute('data-road-phase')==='ending') break;
    await phase(page,'event').waitFor();
    const fightChoice=page.locator(choice+'[data-combat]');
    const control=await fightChoice.count()?fightChoice.first():page.locator(choice).first();
    await control.click();
    await page.waitForFunction(() => document.querySelector('[data-road-phase]')?.dataset.roadPhase !== 'event');
    if(await panel.getAttribute('data-road-phase')==='combat'){
      fights++;
      await page.locator(choice+'[data-choice="guard"]').click();
      await page.locator('[data-road-auto]').click();
      await page.locator('dialog[data-road-battle-result][open]').waitFor();
      await shot(page,mobile?'battle-mobile':'battle-desktop');
      await page.keyboard.press('Escape');
      await page.locator('dialog[open]').waitFor({state:'hidden'});
    }
    await phase(page,'result').waitFor();
    await fits(page,page.locator(app+' [data-road-next]'),'next scene');
    await page.locator(app+' [data-road-next]').click();
    await page.waitForFunction(() => document.querySelector('[data-road-phase]')?.dataset.roadPhase !== 'result');
  }
  await phase(page,'ending').waitFor();
  const final=roadView((await detail(page)).save);
  assert.equal(final.log.length,9);
  if (!live&&!mobile) assert.ok(fights>0);
  await page.getByRole('button',{name:'翻阅这趟行记'}).click();
  assert.equal(await page.locator('dialog[open] .road-history ol li:not(.road-start)').count(),9);
  await page.getByRole('button',{name:'关闭',exact:true}).click();
  await page.getByRole('button',{name:'再转一世'}).click();
  await page.locator('[data-fate-accept]').waitFor();
  assert.ok(roadView((await detail(page)).save).pastEndings.some(end=>end.title===final.ending.title));
  if(!live&&!mobile){
    const fixture=JSON.parse(await readFile(new URL('./fixtures/jianghu-v2-active.json',import.meta.url))).active;
    await installFixture(page,fixture);
    await page.getByRole('button',{name:'翻看旧江湖档案'}).click();
    assert.match(await page.getByRole('dialog').innerText(),/芦花水汊/);
    await page.keyboard.press('Escape'); await page.locator('[data-fate-draw]').click();
    await page.locator('[data-fate-accept]').waitFor();
    const saved=await detail(page);
    assert.equal(saved.save.legacy.trip.id,fixture.trip.id);
  }
  assert.deepEqual(errors,[]);
  console.log((mobile?'360×740':'1366×768')+' · '+final.ending.title+' · nine decisions · '+fights+' fights; guest return, equipment and history verified');
  await context.close();
}
const browser=await chromium.launch();
try { await tour(browser,false); await tour(browser,true); } finally { await browser.close(); }
