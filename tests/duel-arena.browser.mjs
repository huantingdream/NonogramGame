import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import {
  addDuelMember, createDuel, projectDuel, selectDuelClass, startDuel, submitDuelMove
} from '../shared/duel.js';

const base = process.env.GAME_BASE_URL || 'http://127.0.0.1:7100/';
const arenaSelector = '[aria-label="切磋演武场"]';
const arena = page => page.locator(arenaSelector);
const canvasSelector = '.duel-stage__canvas';
const mounted = stage => stage.locator(canvasSelector).waitFor({ state: 'visible' });

async function waitForStage(page, attributes) {
  await page.locator(arenaSelector + attributes).waitFor();
}

async function pausePlaybackClock(page) {
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 5000);
}

async function watchArena(page, { disableWebGL = false } = {}) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && message.text().includes('THREE.WebGLProgram')) errors.push(message.text());
  });
  await page.addInitScript(({ arenaSelector, canvasSelector, disableWebGL }) => {
    if (disableWebGL) {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        if (['webgl2', 'webgl', 'experimental-webgl'].includes(type)) return null;
        return getContext.call(this, type, ...args);
      };
      return;
    }

    window.duelArenaFrames = {};
    for (const method of ['drawArrays', 'drawElements']) {
      const draw = WebGL2RenderingContext.prototype[method];
      WebGL2RenderingContext.prototype[method] = function (...args) {
        const result = draw.apply(this, args);
        const stage = this.canvas.matches(canvasSelector) && this.canvas.closest(arenaSelector);
        if (stage && !window.duelArenaFrames[stage.dataset.phase]) {
          window.duelArenaFrames[stage.dataset.phase] = {
            hp: [...stage.querySelectorAll('[data-current-hp]')].map(node => Number(node.dataset.currentHp)),
            hitStop: Number(stage.dataset.hitStop ?? 0)
          };
        }
        return result;
      };
    }
  }, { arenaSelector, canvasSelector, disableWebGL });
  return errors;
}

async function checkLiveRoom(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = await watchArena(page);
  const left = { id: 'left', name: '北桥' };
  const right = { id: 'right', name: '南岸' };
  const room = { code: 'ABCDEFGHJK', hostId: left.id };
  const lobby = addDuelMember(createDuel(left), right);
  const chosen = selectDuelClass(selectDuelClass(lobby, left.id, 'swordsman'), right.id, 'staff');
  const started = startDuel(chosen, Date.now());
  let state = submitDuelMove(started, { playerId: right.id, round: 1, move: 'dodge', actionId: randomUUID() }, Date.now());
  const projection = () => ({ room: projectDuel(state, room, left.id, Date.now()) });
  const submitted = [];
  await page.route('**/api/auth/me', route => route.fulfill({ json: { user: { uid: left.id, displayName: left.name } } }));
  await page.route(`**/api/duel/rooms/${room.code}`, route => route.fulfill({ json: projection() }));
  await page.route(`**/api/duel/rooms/${room.code}/move`, async route => {
    const { accountId, ...data } = route.request().postDataJSON();
    submitted.push({ accountId, ...data });
    state = submitDuelMove(state, { ...data, playerId: left.id }, Date.now());
    await route.fulfill({ json: projection() });
  });
  try {
    await page.goto(new URL(`/duel/${room.code}`, base).href);
    await waitForStage(page, '[data-phase="idle"][data-renderer="three"]');
    await mounted(arena(page));
    assert.equal(await page.locator('.duel-turns').count(), 0, 'an opponent’s locked move is hidden');
    await page.locator('[data-move="strike"]').click();
    // Let every animation beat reach WebGL regardless of the runner's frame rate.
    await pausePlaybackClock(page);
    await page.getByRole('button', { name: '确认封招' }).click();
    await waitForStage(page, '[data-phase="windup"]');
    await page.clock.runFor(2100);
    await waitForStage(page, '[data-phase="done"][data-renderer="three"]');
    assert.equal(submitted.length, 1);
    assert.equal(submitted[0].accountId, left.id);
    assert.equal(submitted[0].round, 1);
    assert.equal(submitted[0].move, 'strike');
    const [turn] = state.history;
    assert.equal(turn.exchanges[0].type, 'hit');
    const frames = await page.evaluate(() => window.duelArenaFrames);
    assert.deepEqual(frames.commit, { hp: turn.before.map(member => member.hp), hitStop: 0 }, 'attack draws before damage is applied');
    assert.deepEqual(frames.impact, { hp: turn.after.map(member => member.hp), hitStop: 64 }, 'ordinary hit pauses with the server-authoritative damage');
    assert.equal(await arena(page).getAttribute('data-duel-event'), 'hit');
    await page.locator('[data-move="strike"]:enabled').waitFor();

    const replay = page.locator('[data-replay-turn="1"]');
    await replay.focus();
    await page.keyboard.press('Enter');
    const fullscreen = page.locator('dialog.duel-cinematic:modal');
    await fullscreen.waitFor();
    await page.clock.runFor(80);
    await fullscreen.locator(`${arenaSelector}[data-renderer="three"]`).waitFor();
    await page.keyboard.press('Escape');
    await fullscreen.waitFor({ state: 'hidden' });
    await page.clock.resume();
    await waitForStage(page, '[data-phase="idle"][data-renderer="three"]');
    assert.ok(await replay.evaluate(button => button === document.activeElement));

    const restoreContext = await arena(page).locator(canvasSelector).evaluateHandle(canvas => {
      const context = canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
      context.loseContext();
      return () => context.restoreContext();
    });
    await waitForStage(page, '[data-renderer="fallback"]');
    assert.ok(await arena(page).locator('.duel-stage__sprite').first().isVisible());
    await restoreContext.evaluate(restore => restore());
    await waitForStage(page, '[data-renderer="three"]');
    await restoreContext.dispose();
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

async function checkDemoContacts(browser) {
  const page = await browser.newPage({ viewport: { width: 960, height: 680 } });
  // These assertions sample the DOM duel beats, independent of the WebGL renderer.
  const errors = await watchArena(page, { disableWebGL: true });
  const demos = [
    { id: 'blade-special', event: 'guard', before: [18, 16], after: [18, 12], hold: 132, impactDuration: 180 },
    { id: 'swordsman-special', event: 'counter', before: [16, 20], after: [16, 17], hold: 82, impactDuration: 175, parry: 48 },
    { id: 'staff-special', event: 'counter', before: [20, 18], after: [20, 15], hold: 92, impactDuration: 180, parry: 58 },
    { id: 'interrupt', event: 'interrupt', before: [16, 20], after: [16, 16], hold: 76, impactDuration: 175 },
    { id: 'guard', event: 'guard', before: [16, 20], after: [16, 20], hold: 52, impactDuration: 175 },
    { id: 'dodge', event: 'dodge', before: [18, 20], after: [18, 20], hold: 0, impactDuration: 175 }
  ];

  try {
    await page.route('**/api/auth/me', route => route.fulfill({ json: { user: null } }));
    await page.goto(new URL('/duel/', base).href);
    await waitForStage(page, '[data-phase="idle"][data-renderer="fallback"]');
    await pausePlaybackClock(page);
    await page.evaluate(arenaSelector => {
      window.duelDemoBeats = {};
      const capture = () => {
        const stage = document.querySelector(`dialog[open] ${arenaSelector}`);
        if (!stage) return;
        const { phase, hitStop, duelEvent } = stage.dataset;
        window.duelDemoBeats[phase] ??= {
          at: performance.now(),
          hold: Number(hitStop ?? 0),
          event: duelEvent,
          hp: [...stage.querySelectorAll('[data-current-hp]')].map(node => Number(node.dataset.currentHp))
        };
      };
      new MutationObserver(capture).observe(document.body, {
        childList: true, subtree: true, attributes: true,
        attributeFilter: ['open', 'data-phase', 'data-renderer', 'data-hit-stop', 'data-duel-event', 'data-current-hp']
      });
    }, arenaSelector);

    for (const demo of demos) {
      await page.evaluate(() => { window.duelDemoBeats = {}; });
      const trigger = page.locator(`[data-demo="${demo.id}"]`);
      await trigger.focus();
      await trigger.dispatchEvent('click');
      await page.clock.runFor(3200);
      const { commit, parry, releaseStrike, impact, follow } = await page.evaluate(() => window.duelDemoBeats);
      assert.ok(commit && impact && follow, `${demo.id} reaches commit, impact, and follow-through`);
      assert.deepEqual(commit.hp, demo.before, demo.id);
      assert.equal(impact.event, demo.event, demo.id);
      assert.deepEqual(impact.hp, demo.after, demo.id);
      assert.equal(impact.hold, demo.hold, demo.id);
      assert.ok(Math.abs(follow.at - impact.at - demo.impactDuration - demo.hold) <= 2, `${demo.id} impact duration`);
      assert.equal(follow.hold, 0, demo.id);
      if (demo.parry) {
        assert.deepEqual(parry.hp, demo.before, demo.id);
        assert.equal(parry.hold, demo.parry, demo.id);
        assert.ok(commit.at < parry.at && parry.at < releaseStrike.at && releaseStrike.at < impact.at, demo.id);
      }
      assert.equal(await page.locator('dialog[open]').count(), 0, `${demo.id} completes playback`);
      assert.equal(await page.locator(`${arenaSelector}[data-phase="done"]`).count(), 1, `${demo.id} returns to the lobby stage`);
      assert.ok(await trigger.evaluate(button => button === document.activeElement), `${demo.id} returns focus to its demo button`);
    }
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

async function checkLobby(browser, disableWebGL) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    reducedMotion: disableWebGL ? 'reduce' : 'no-preference'
  });
  const errors = await watchArena(page, { disableWebGL });
  await page.route('**/api/auth/me', route => route.fulfill({ json: { user: null } }));
  try {
    await page.goto(new URL('/duel/', base).href);
    await page.getByRole('button', { name: '登录后开房' }).waitFor();
    const renderer = disableWebGL ? 'fallback' : 'three';
    await waitForStage(page, `[data-phase="idle"][data-renderer="${renderer}"]`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    if (!disableWebGL) {
      await mounted(arena(page));
      assert.ok(await arena(page).locator(canvasSelector).evaluate(canvas =>
        canvas.clientWidth > 0 && canvas.clientWidth <= innerWidth && canvas.width >= canvas.clientWidth));
      await pausePlaybackClock(page);
    }
    await page.locator('[data-demo="interrupt"]').tap();
    if (disableWebGL) {
      await waitForStage(page, '[data-phase="done"][data-duel-event="interrupt"][data-renderer="fallback"]');
      assert.ok(await arena(page).locator('.duel-stage__sprite').first().isVisible());
      assert.equal(await page.locator('dialog.duel-cinematic[open]').count(), 0);
    } else {
      const fullscreen = page.locator('dialog.duel-cinematic:modal');
      await fullscreen.waitFor();
      await page.clock.runFor(80);
      await fullscreen.locator(`${arenaSelector}[data-renderer="three"]`).waitFor();
      await fullscreen.getByRole('button', { name: '跳过演出' }).tap();
      await fullscreen.waitFor({ state: 'hidden' });
      await page.clock.resume();
      await waitForStage(page, '[data-phase="done"][data-renderer="three"]');
    }
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
try {
  await checkLiveRoom(browser);
  await checkDemoContacts(browser);
  await checkLobby(browser, false);
  await checkLobby(browser, true);
  console.log('PASS: 3D duel live hit, six demo contact rhythms, fullscreen replay, mobile, and WebGL fallback');
} finally {
  await browser.close();
}
