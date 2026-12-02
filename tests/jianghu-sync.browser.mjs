import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { createPool } from '../server/db.js';
import { roadView } from '../shared/jianghu/road.js';

const base = process.env.GEJIAN_TEST_URL || 'http://127.0.0.1:7100';
if (process.env.MYSQL_DATABASE !== 'gejian_test' || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) {
  throw new Error('Run against a local app backed by the isolated gejian_test database.');
}
const pool = createPool();
const email = 'jianghu-' + randomUUID() + '@example.test';
const password = 'isolated-browser-test';
const browser = await chromium.launch();

async function guest(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('gejian-jianghu', 1);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('records');
      const read = tx.objectStore('records').get('guest');
      read.onsuccess = () => resolve(read.result);
      read.onerror = () => reject(read.error);
      tx.oncomplete = () => db.close();
    };
    open.onerror = () => reject(open.error);
  }));
}
async function cloud(page) {
  return page.evaluate(async () => (await fetch('/api/me/jianghu')).json());
}
async function signIn(page, register) {
  await page.locator('#accountButton').click();
  if (register) {
    await page.locator('[data-auth-mode="register"]').click();
    await page.locator('#nicknameInput').fill('江湖联调');
  }
  await page.locator('#emailInput').fill(email);
  await page.locator('#passwordInput').fill(password);
  await page.locator('#authSubmitButton').click();
  await page.locator('#authModal').waitFor({ state: 'hidden' });
}
async function signOut(page) {
  await page.locator('#accountButton').click();
  await page.locator('#signOutButton').click();
  await page.getByText('本机游客存档', { exact: true }).waitFor();
}

try {
  const owner = await browser.newContext({reducedMotion:'reduce'}), traveler = await browser.newContext({reducedMotion:'reduce'});
  const page = await owner.newPage();
  await page.goto(base + '/jianghu/');
  await page.locator('[data-fate-draw]').click();
  await page.locator('[data-fate-accept]').click();
  await page.locator('[data-road-phase="event"]').waitFor();
  const sibling = await owner.newPage();
  await sibling.goto(base + '/jianghu/');
  const first = await guest(page);
  await sibling.locator('[data-road-step="'+first.save.road.step+'"]').waitFor();
  await page.locator('[data-road-choice]').first().click();
  await sibling.locator('[data-road-phase="result"]').waitFor();
  const local = await guest(page);
  assert.equal(roadView(local.save).log.length, 1);
  assert.deepEqual(await guest(sibling), local);
  assert.equal(await page.locator('.jh-error').count() + await sibling.locator('.jh-error').count(), 0);
  await sibling.close();
  await page.goto(base + '/#minesweeper');
  await signIn(page, true);
  await page.goto(base + '/jianghu/');
  await page.getByText('账号云存档', {exact:true}).waitFor();
  await page.locator('[data-road-phase="result"]').waitFor();
  const imported = await cloud(page);
  assert.deepEqual(imported.save,local.save);
  // Commit the turn on the server and lose only its reply. The browser retries
  // with the same action id so the next page opens once.
  const payloadIds = [];
  await page.route('**/api/me/jianghu/actions', async route => {
    const payload = route.request().postDataJSON();
    if (payload.action.type !== 'roadContinue') return route.continue();
    payloadIds.push(payload.actionId);
    if (payloadIds.length > 1) return route.continue();
    const response = await route.fetch();
    assert.equal(response.status(),200,await response.text());
    await route.abort('connectionreset');
  });
  await page.locator('[data-road-next]').click();
  await page.locator('[data-road-phase="event"]').waitFor();
  const sent = await cloud(page);
  assert.deepEqual(payloadIds,[payloadIds[0],payloadIds[0]]);
  assert.equal(sent.revision, imported.revision + 1);
  assert.equal(roadView(sent.save).index,1);
  await page.unroute('**/api/me/jianghu/actions');

  const other = await traveler.newPage();
  await other.goto(base + '/jianghu/');
  await other.locator('[data-fate-draw]').click();
  await other.locator('[data-fate-accept]').waitFor();
  const otherGuest = await guest(other);
  assert.equal(roadView(otherGuest.save).phase,'draft');
  await signIn(other, false);
  await other.getByText('账号云存档', {exact:true}).waitFor();
  await other.locator('[data-road-step="'+sent.save.road.step+'"]').waitFor();
  assert.deepEqual((await cloud(other)).save, sent.save);

  // Hold the second device's request while the first settles. It must recover by
  // reading the winner's state, even if both clicked the same scene.
  let release, intercepted;
  const barrier = new Promise(resolve => { release = resolve; });
  const waiting = new Promise(resolve => { intercepted = resolve; });
  await other.route('**/api/me/jianghu/actions', async route => { intercepted(); await barrier; await route.continue(); });
  const staleReply = other.waitForResponse(r => r.url().endsWith('/api/me/jianghu/actions'));
  await other.locator('[data-road-choice]:not([data-combat])').last().click();
  await waiting;
  try {
    await page.locator('[data-road-choice]:not([data-combat])').first().click();
    await page.locator('[data-road-phase="result"]').waitFor();
  } finally { release(); }
  assert.equal((await staleReply).status(),409);
  await other.locator('[data-road-phase="result"]').waitFor();
  const winner = await cloud(page);
  assert.deepEqual((await cloud(other)).save,winner.save);
  assert.equal(winner.revision,sent.revision+1);
  assert.equal(roadView(winner.save).log.length,2);
  await other.unroute('**/api/me/jianghu/actions');
  await signOut(other);
  await other.locator('[data-fate-accept]').waitFor();
  assert.deepEqual(await guest(other),otherGuest);
  await signOut(page);
  await page.locator('[data-road-phase="result"]').waitFor();
  assert.deepEqual(await guest(page),local);
  console.log('Guest tab sync, first-login import, dropped-reply retry, two-device conflict and both guest restores passed.');
} finally {
  await browser.close();
  await pool.execute('DELETE FROM users WHERE email=?', [email]);
  await pool.end();
}
