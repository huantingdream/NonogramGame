import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { MAPS, tileAt } from '../src/cqb/maps.js';

const base = new URL(process.env.GAME_BASE_URL || 'http://127.0.0.1:7100/');
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Use a local test server');

async function addMovement(page, terrain) {
  const map = page.getByTestId('cqb-map');
  await map.waitFor();
  const origin = await map.getAttribute('data-cqb-cell');
  assert.match(origin, /^\d+,\d+$/);
  const [x, y] = origin.split(',').map(Number);
  const possible = [
    { key: 'ArrowDown', dx: 0, dy: 1 },
    { key: 'ArrowUp', dx: 0, dy: -1 },
    { key: 'ArrowRight', dx: 1, dy: 0 },
    { key: 'ArrowLeft', dx: -1, dy: 0 },
  ];
  const move = possible.find(({ dx, dy }) => [1, 2].every(step => tileAt(terrain, x + dx * step, y + dy * step)?.type === 'floor'));
  assert.ok(move, 'The random starting cell has a nearby walking route');

  await map.focus();
  await map.press(move.key);
  await map.press(move.key);
  assert.equal(await map.getAttribute('data-cqb-cell'), `${x + move.dx * 2},${y + move.dy * 2}`);
  await map.press('Enter');
  await page.getByRole('list', { name: '已排入时间线的动作' }).getByRole('listitem').first().waitFor();
  return possible.find(({ dx, dy }) => dx === -move.dx && dy === -move.dy).key;
}

async function testDesktop(browser) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 980 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.route('**/api/**', route => route.fulfill({ json: { user: null } }));
    await page.goto(base.href);
    const lobbyEntry = page.getByRole('link', { name: /交界行动.*去试玩/ });
    await lobbyEntry.click();
    assert.equal(new URL(page.url()).pathname, '/cqb/');

    await page.getByTestId('cqb-start').click();
    const stepBack = await addMovement(page, MAPS[0]);
    const map = page.getByTestId('cqb-map');
    await map.press(stepBack);
    await map.press('Shift+Enter');
    await page.getByText('在地图上选择攻击目标', { exact: false }).first().waitFor();
    await map.press(stepBack);
    await map.press('Enter');
    const attack = page.getByTestId('cqb-move-attack');
    await attack.waitFor();
    const before = await attack.getAttribute('aria-label');
    await attack.press('ArrowLeft');
    if (await attack.getAttribute('aria-label') === before) await attack.press('ArrowRight');
    assert.notEqual(await attack.getAttribute('aria-label'), before, 'The quick attack can be shifted along the movement timeline');

    await attack.scrollIntoViewIfNeeded();
    const position = await attack.boundingBox();
    const axis = await page.locator('.cqb-time-axis').boundingBox();
    const afterKeyboard = await attack.getAttribute('aria-label');
    const x = position.x + position.width / 2;
    const y = position.y + position.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + axis.width * 0.06, y, { steps: 4 });
    await page.mouse.up();
    assert.notEqual(await attack.getAttribute('aria-label'), afterKeyboard, 'Dragging moves the quick attack along the timeline');

    await page.getByRole('button', { name: '追加移动段' }).click();
    await map.press('Enter');
    assert.equal(await page.getByRole('list', { name: '已排入时间线的动作' }).getByRole('listitem').count(), 2);

    for (let round = 1; round <= 10; round++) {
      await page.getByTestId('cqb-round').filter({ hasText: new RegExp(`^${String(round).padStart(2, '0')}\\s*/\\s*10$`) }).waitFor();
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

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
try {
  await testDesktop(browser);
  await testMobile(browser);
  console.log('PASS: CQB lobby discovery, movement and pointer timeline editing, complete 10-round match, and private mobile handoffs');
} finally {
  await browser.close();
}
