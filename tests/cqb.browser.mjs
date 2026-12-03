import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { MAPS, tileAt } from '../src/cqb/maps.js';
import { makeTacticalCamera } from '../src/cqb/tactical-world.js';

const base = new URL(process.env.GAME_BASE_URL || 'http://127.0.0.1:7100/');
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Use a local test server');

async function goToCell(map, x, y) {
  const [fromX, fromY] = (await map.getAttribute('data-cqb-cell')).split(',').map(Number);
  for (let i = 0; i < Math.abs(x - fromX); i++) await map.press(x > fromX ? 'ArrowRight' : 'ArrowLeft');
  for (let i = 0; i < Math.abs(y - fromY); i++) await map.press(y > fromY ? 'ArrowDown' : 'ArrowUp');
}

async function choose(page, label) {
  const command = page.getByRole('menuitem', { name: label, exact: true });
  await command.waitFor();
  await command.press('Enter');
}

async function clearPlan(page) {
  await page.getByRole('button', { name: '添加行动', exact: true }).click();
  await choose(page, '其他');
  await choose(page, '清空');
}

async function mapPointer(field, surface, x, y) {
  const bounds = await surface.boundingBox();
  const [angle, tilt, centerX, centerY] = await Promise.all(['angle', 'tilt', 'x', 'y'].map(async key =>
    Number(await field.getAttribute(`data-cqb-camera-${key}`))));
  const rig = makeTacticalCamera(MAPS[0]);
  rig.frame(bounds.width, bounds.height, angle, 1.56, { x: centerX, y: centerY }, tilt);
  const screen = rig.project(x, y, 0, bounds.width, bounds.height);
  return [screen.x + bounds.x, screen.y + bounds.y];
}

async function testDesktop(browser) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.addInitScript(() => {
      const getRandomValues = Crypto.prototype.getRandomValues;
      Crypto.prototype.getRandomValues = function (array) {
        if (array instanceof Uint32Array && array.length === 1) { array[0] = 123; return array; }
        return getRandomValues.call(this, array);
      };
    });
    await page.route('**/api/**', route => route.fulfill({ json: { user: null } }));
    await page.goto(base.href);
    const lobbyEntry = page.getByRole('link', { name: /交界行动.*去试玩/ });
    await lobbyEntry.click();
    assert.equal(new URL(page.url()).pathname, '/cqb/');
    await page.getByTestId('cqb-start').click();
    const map = page.getByTestId('cqb-map');
    await map.waitFor();
    const field = page.locator('.cqb-map[data-free-camera]');
    const origin = [0, 1];
    assert.equal(await map.getAttribute('data-cqb-cell'), origin.join(','));
    assert.equal(await field.getAttribute('data-cqb-path-end'), null);
    const cameraPosition = async () => Promise.all(['x', 'y'].map(async axis => Number(await field.getAttribute('data-cqb-camera-' + axis))));
    assert.deepEqual(await cameraPosition(), origin);
    const bounds = await map.boundingBox();
    assert.equal(bounds.width, 1440);
    assert.equal(bounds.height, 900);

    const initialAngle = await field.getAttribute('data-cqb-camera-angle');
    await page.mouse.move(860, 330);
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(955, 382, { steps: 4 });
    await page.mouse.up({ button: 'middle' });
    assert.notEqual(await field.getAttribute('data-cqb-camera-angle'), initialAngle);
    await map.focus();
    await page.keyboard.down('d');
    await field.and(page.locator('[data-cqb-camera-detached]')).waitFor();
    const angleWhilePanning = await field.getAttribute('data-cqb-camera-angle');
    await page.mouse.move(860, 330);
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(910, 350, { steps: 4 });
    await page.mouse.up({ button: 'middle' });
    await page.keyboard.up('d');
    assert.notEqual(await field.getAttribute('data-cqb-camera-angle'), angleWhilePanning);
    const shifted = await cameraPosition();
    assert.notDeepEqual(shifted, origin);
    assert.ok(Math.hypot(shifted[0] - origin[0], shifted[1] - origin[1]) <= 7.01);
    await page.getByRole('button', { name: '回到主控角色' }).click();
    assert.deepEqual(await cameraPosition(), origin);

    assert.equal(tileAt(MAPS[0], 3, 1).type, 'wall');
    await goToCell(map, 3, 1);
    await map.press('Enter');
    assert.equal(await page.getByTestId('cqb-timeline-segment').count(), 0);
    await map.press('Shift+F10');
    assert.equal(await page.getByRole('menu').count(), 0);

    await goToCell(map, 0, 2);
    await map.press('Enter');
    const movement = page.locator('[data-segment-type="move"]');
    await movement.waitFor();
    const firstDuration = await page.getByTestId('cqb-duration').textContent();
    await goToCell(map, 0, 4);
    await map.press('Shift+Enter');
    assert.notEqual(await page.getByTestId('cqb-duration').textContent(), firstDuration);
    assert.equal(await field.getAttribute('data-cqb-waypoints'), '2');
    assert.equal(await field.getAttribute('data-cqb-path-end'), '0,4');

    const [routeX, routeY] = await mapPointer(field, map, 0, 2);
    await page.mouse.click(routeX, routeY, { button: 'right' });
    const routeMenu = page.getByRole('menu');
    await routeMenu.waitFor();
    assert.deepEqual(await routeMenu.getByRole('menuitem').allTextContents(), ['快速攻击', '更改移动方式', '其他']);
    await choose(page, '快速攻击');
    assert.deepEqual(await routeMenu.getByRole('menuitem').allTextContents(), ['快速攻击', '快拔副武器', '快抛']);
    await choose(page, '快速攻击');
    await page.getByRole('status').filter({ hasText: '选取射击方向' }).waitFor();
    await field.and(page.locator('[data-cqb-attack-preview="firearm"]')).waitFor();
    const direction = () => field.getAttribute('data-cqb-aim-direction');
    const previewOrigin = () => Promise.all(['x', 'y'].map(axis => field.getAttribute(`data-cqb-aim-${axis}`)));
    const initialAim = await direction();
    await map.press('ArrowLeft');
    assert.notEqual(await direction(), initialAim);
    await map.press('Enter');
    const attack = page.getByTestId('cqb-move-attack');
    await attack.waitFor();
    const before = await attack.getAttribute('aria-label');
    const lockedDirection = await direction();
    const firstOrigin = await previewOrigin();
    await attack.press('ArrowLeft');
    assert.notEqual(await attack.getAttribute('aria-label'), before);
    assert.equal(await direction(), lockedDirection);
    assert.notDeepEqual(await previewOrigin(), firstOrigin);
    await attack.press('Shift+F10');
    await choose(page, '攻击');
    await choose(page, '标准攻击');
    await page.locator('.cqb-command-track:not(.is-motion) [data-segment-type="attack"]').waitFor();
    assert.equal(await attack.count(), 0);
    await clearPlan(page);
    assert.equal(await field.getAttribute('data-cqb-path-end'), null);

    await goToCell(map, 0, 4);
    await map.press('Enter');
    assert.equal(await movement.getAttribute('data-grid-count'), '3');
    const arrival = Number(await movement.getAttribute('data-end'));
    await page.locator('[data-wait-gap]').click();
    await choose(page, '攻击');
    await choose(page, '快速攻击');
    const firstPoint = await mapPointer(field, map, 1.08, 4.01);
    const secondPoint = await mapPointer(field, map, 1.34, 4.23);
    await page.mouse.move(...firstPoint);
    const firstAngle = await direction();
    await page.mouse.move(...secondPoint);
    assert.notEqual(await direction(), firstAngle, 'aim changes inside a single map cell');
    await page.mouse.click(...secondPoint);
    const shot = page.locator('.cqb-command-track:not(.is-motion) [data-segment-type="attack"]');
    assert.equal(Number(await shot.getAttribute('data-start')), arrival);
    await shot.dblclick();
    await page.getByRole('status').filter({ hasText: '选取射击方向' }).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await shot.getAttribute('data-invalid'), null);

    const scale = page.locator('.cqb-command-scale');
    const dragWidth = (await scale.boundingBox()).width;
    const shotBox = await shot.boundingBox();
    const pointer = { x: shotBox.x + 6, y: shotBox.y + shotBox.height / 2 };
    const trimRoute = async () => {
      await page.mouse.move(pointer.x, pointer.y);
      await page.mouse.down();
      await page.mouse.move(pointer.x - dragWidth * (arrival / 3 + 0.15) / 5, pointer.y, { steps: 5 });
      await page.waitForFunction(() => Number(document.querySelector('[data-segment-type="move"]')?.dataset.gridCount) < 3);
    };
    await trimRoute();
    assert.notEqual(await field.getAttribute('data-cqb-path-end'), '0,4');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    assert.equal(await movement.getAttribute('data-grid-count'), '3');
    assert.equal(await field.getAttribute('data-cqb-path-end'), '0,4');
    await trimRoute();
    await page.mouse.up();
    assert.ok(Number(await movement.getAttribute('data-grid-count')) < 3);
    assert.equal(await field.getAttribute('data-cqb-path-count'), await movement.getAttribute('data-grid-count'));
    assert.notEqual(await field.getAttribute('data-cqb-path-end'), '0,4');
    assert.equal(await shot.getAttribute('data-start'), await movement.getAttribute('data-end'));
    await clearPlan(page);

    await goToCell(map, 0, 4);
    await map.press('Enter');
    const durationBeforePace = Number.parseFloat(await page.getByTestId('cqb-duration').textContent());
    await goToCell(map, 0, 2);
    await map.press('Shift+F10');
    await choose(page, '更改移动方式');
    await choose(page, '全速');
    await page.locator('[data-segment-type="pace"]').waitFor();
    assert.ok(Number.parseFloat(await page.getByTestId('cqb-duration').textContent()) < durationBeforePace);
    await clearPlan(page);

    await page.getByRole('button', { name: /切换姿态，当前站立/ }).click();
    assert.equal(await page.getByRole('menuitem').count(), 2);
    await choose(page, '蹲姿');
    await page.locator('[data-segment-type="stance"]').waitFor();
    assert.ok(Number(await page.getByRole('meter', { name: '甲量' }).getAttribute('aria-valuemax')) > 0);
    await clearPlan(page);

    await goToCell(map, 11, 8);
    await map.press('Enter');
    assert.equal(await field.getAttribute('data-cqb-path-count'), await movement.getAttribute('data-grid-count'));
    assert.equal(await field.getAttribute('data-cqb-path-end'), '3,5');
    await goToCell(map, 4, 5);
    await map.press('Shift+F10');
    assert.equal(await page.getByRole('menu').count(), 0, 'unreachable tail cannot open the route menu');
    const geometry = await scale.boundingBox();
    await page.mouse.click(geometry.x + geometry.width * 0.92, geometry.y + 30, { button: 'right' });
    await choose(page, '攻击');
    await choose(page, '瞄准攻击');
    await map.press('Enter');
    const aimed = page.locator('[data-segment-type="attack"]').filter({ has: page.locator('svg') });
    assert.equal(await aimed.getAttribute('data-invalid'), 'true');
    assert.ok(Number.parseFloat(await page.getByTestId('cqb-duration').textContent()) > 5);
    assert.equal(await page.getByTestId('cqb-plan-submit').isDisabled(), true);
    const clip = await aimed.boundingBox();
    await page.mouse.move(clip.x + 3, clip.y + clip.height / 2);
    await page.mouse.down();
    await page.mouse.move(clip.x + 3 - geometry.width * 0.43, clip.y + clip.height / 2, { steps: 6 });
    await page.mouse.up();
    assert.equal(await aimed.getAttribute('data-invalid'), null);
    assert.equal(await page.getByTestId('cqb-plan-submit').isEnabled(), true);
    await clearPlan(page);

    await page.getByRole('button', { name: '添加行动', exact: true }).click();
    await choose(page, '特殊移动');
    await choose(page, '跳跃');
    await goToCell(map, 2, 1);
    await map.press('Enter');
    await page.getByRole('button', { name: /跳跃 .* 秒/ }).waitFor();
    assert.equal(await page.getByTestId('cqb-plan-submit').isEnabled(), true);

    for (let round = 1; round <= 10; round++) {
      const number = String(round).padStart(2, '0');
      await page.getByTestId('cqb-round').filter({ hasText: number + ' / 10' }).waitFor();
      await page.getByTestId('cqb-plan-submit').click();
      await page.getByRole('slider', { name: '回放进度' }).waitFor();
      await page.getByTestId('cqb-skip-replay').click();
    }
    await page.getByText('完成 10 回合', { exact: true }).waitFor();
    await page.getByRole('heading', { level: 1, name: /平局|获胜/ }).waitFor();
    await page.getByRole('button', { name: '再开一局' }).click();
    await page.getByTestId('cqb-start').waitFor();
    await page.getByRole('link', { name: '返回大厅', exact: true }).click();
    assert.equal(new URL(page.url()).pathname, '/');
    await lobbyEntry.waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

async function testMobile(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(new URL('/cqb/', base).href);
    await page.getByRole('button', { name: /30\s*回合/ }).click();
    await page.getByRole('button', { name: '个人乱斗' }).click();
    await page.getByRole('button', { name: '2 人', exact: true }).click();
    await page.getByRole('button', { name: '回声中庭' }).click();
    await page.getByRole('button', { name: '玩家 2', exact: true }).tap();
    await page.getByRole('button', { name: /远望组/ }).tap();
    await page.getByTestId('cqb-start').tap();
    await page.getByTestId('cqb-map').waitFor();
    assert.match(await page.getByTestId('cqb-round').textContent(), /30/);
    const { clientWidth, scrollWidth } = await page.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    assert.ok(scrollWidth <= clientWidth, 'The tactical interface fits a mobile viewport');

    await page.getByTestId('cqb-plan-submit').tap();
    await page.getByRole('button', { name: '开始规划' }).waitFor();
    assert.equal(await page.getByTestId('cqb-map').count(), 0, 'The previous player’s plan is hidden during handoff');
    await page.getByRole('button', { name: '开始规划' }).tap();
    await page.getByText(/远望组.*视距 10 格/).waitFor();
    await page.getByTestId('cqb-plan-submit').tap();
    await page.getByRole('button', { name: '查看回放' }).tap();
    await page.getByTestId('cqb-skip-replay').tap();
    await page.getByRole('button', { name: '查看回放' }).tap();
    await page.getByTestId('cqb-skip-replay').tap();
    await page.getByRole('button', { name: '开始规划' }).tap();
    await page.getByTestId('cqb-round').filter({ hasText: '02' }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

async function testEditor(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    await page.goto(new URL('/cqb/', base).href);
    await page.getByRole('button', { name: '新建地图', exact: true }).tap();
    await page.getByRole('textbox', { name: '地图名称' }).fill('北桥测试场');
    await page.getByRole('button', { name: '平面', exact: true }).tap();
    await page.getByRole('button', { name: 'J08 地板 室外', exact: true }).click();
    await page.getByRole('button', { name: 'J08 墙体 室外', exact: true }).waitFor();
    await page.getByTestId('cqb-save-map').tap();
    await page.reload();
    await page.getByRole('button', { name: '北桥测试场', exact: true }).tap();
    await page.getByTestId('cqb-start').tap();
    await page.getByRole('heading', { name: '北桥测试场' }).waitFor();
  } finally {
    await page.close();
  }
}

async function testFallbackAttacks(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        return type === 'webgl2' ? null : getContext.call(this, type, ...args);
      };
      const getRandomValues = Crypto.prototype.getRandomValues;
      Crypto.prototype.getRandomValues = function (array) {
        if (array instanceof Uint32Array && array.length === 1) { array[0] = 123; return array; }
        return getRandomValues.call(this, array);
      };
    });
    await page.goto(new URL('/cqb/', base).href);
    await page.getByTestId('cqb-start').tap();
    const map = page.getByTestId('cqb-map');
    const field = page.locator('.cqb-map[data-free-camera][data-cqb-renderer="canvas"]');
    await field.waitFor();
    await page.getByRole('button', { name: '添加行动', exact: true }).tap();
    await choose(page, '攻击');
    await choose(page, '快速攻击');
    await page.getByRole('status').filter({ hasText: '选取射击方向' }).waitFor();
    const beforeAim = await field.getAttribute('data-cqb-aim-direction');
    const point = await mapPointer(field, map, 1.35, 3.25);
    await page.touchscreen.tap(...point);
    const confirm = page.getByRole('button', { name: '确认攻击' });
    await confirm.waitFor();
    assert.notEqual(await field.getAttribute('data-cqb-aim-direction'), beforeAim);
    assert.equal(await field.getAttribute('data-cqb-target-mode'), 'direction');
    await confirm.tap();
    assert.equal(await field.getAttribute('data-cqb-target-mode'), null);

    const scale = page.locator('.cqb-command-scale');
    const geometry = await scale.boundingBox();
    await page.mouse.click(geometry.x + geometry.width * .8, geometry.y + 25, { button: 'right' });
    await choose(page, '攻击');
    await choose(page, '快抛');
    await page.getByRole('status').filter({ hasText: '选取投掷落点' }).waitFor();
    const landing = await mapPointer(field, map, 0, 3);
    await page.touchscreen.tap(...landing);
    assert.equal(await field.getAttribute('data-cqb-attack-preview'), 'throw');
    assert.equal(await field.getAttribute('data-cqb-landing-y'), '3');
    const throwable = page.getByRole('button', { name: /投掷 .* 秒/ });
    const startup = page.getByRole('slider', { name: '投掷物预启动时间' });
    const previousEnd = Number(await throwable.getAttribute('data-end'));
    await startup.fill('0.1');
    assert.ok(Math.abs(Number(await throwable.getAttribute('data-end')) - previousEnd - .1) < .001);
    await confirm.tap();
    await throwable.dblclick();
    await startup.fill('0.3');
    await page.getByRole('button', { name: '取消选取' }).tap();
    assert.ok(Math.abs(Number(await throwable.getAttribute('data-end')) - previousEnd - .1) < .001);

    const slider = page.getByRole('slider', { name: '回放进度' });
    const startReplay = async () => {
      await page.getByTestId('cqb-plan-submit').tap();
      await slider.waitFor();
      await page.getByRole('button', { name: '暂停回放' }).tap();
    };
    await startReplay();
    await slider.fill('4.65');
    assert.equal(await field.getAttribute('data-cqb-projectile-phase'), 'flying');
    await slider.fill('5');
    assert.equal(await field.getAttribute('data-cqb-projectile-phase'), 'landed');
    await page.getByTestId('cqb-skip-replay').tap();
    assert.equal(await field.getAttribute('data-cqb-projectile-phase'), 'landed');
    await startReplay();
    assert.equal(await field.getAttribute('data-cqb-projectile-phase'), 'landed');
    let burst = false;
    for (const time of [1.3, 1.5, 1.7, 1.9, 2.1, 2.3, 2.5]) {
      await slider.fill(String(time));
      if (await field.getAttribute('data-cqb-burst')) { burst = true; break; }
    }
    assert.ok(burst, 'the carried projectile explodes in the next round');
    await slider.fill('0');
    assert.equal(await field.getAttribute('data-cqb-projectile-phase'), 'landed');
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
try {
  await testDesktop(browser);
  await testMobile(browser);
  await testEditor(browser);
  await testFallbackAttacks(browser);
  console.log('PASS: CQB navigation, timeline, free aim, touch confirmation, Canvas effects, cross-round projectiles, and map editor');
} finally {
  await browser.close();
}
