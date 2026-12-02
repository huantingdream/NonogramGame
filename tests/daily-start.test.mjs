import test from 'node:test';
import assert from 'node:assert/strict';
import { randomSeed, setNextSeed } from '../src/core/utils.js';

let serial = 0;
async function setup(t, onSelect) {
  const toasts = [];
  const element = { addEventListener() {} };
  const toast = {
    set textContent(message) { toasts.push(message); },
    classList: { add() {}, remove() {} }
  };
  for (const [key, value] of Object.entries({
    window: { matchMedia: () => ({ matches: true, addEventListener() {} }), setTimeout: () => 0, clearTimeout() {} },
    document: { querySelector: selector => selector === '#toast' ? toast : element, querySelectorAll: () => [] }
  })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]);
  }
  const games = ['netwalk', 'kenken'].map(id => ({ id, name: id }));
  const daily = await import(`../src/core/daily.js?test=${++serial}`);
  daily.initDaily({ games, onSelect });
  return { daily, toasts };
}

test('daily supplies dated challenge options to the runtime and announces the finished switch', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 3, 8, 12).valueOf() });
  let finishMount;
  const calls = [];
  const { daily, toasts } = await setup(t, (...args) => {
    calls.push(args);
    return new Promise(resolve => { finishMount = resolve; });
  });
  setNextSeed(123);
  const pending = daily.startDaily('netwalk');
  assert.deepEqual(calls, [['netwalk', {
    size: 507, difficulty: 'normal', seed: daily.dailySeed('2026-04-08', 'netwalk', 507, 'normal')
  }]]);
  assert.deepEqual(toasts, []);
  assert.equal(randomSeed(), 123, 'pending daily selection must preserve the queued seed');
  setNextSeed(456);
  finishMount(true);
  await pending;
  assert.equal(randomSeed(), 456, 'finishing daily selection must preserve the queued seed');
  assert.equal(toasts.length, 1);
  assert.match(toasts[0], /netwalk/);
});

test('cancelled daily mounting does not announce the challenge', async t => {
  const { daily, toasts } = await setup(t, async () => false);
  await daily.startDaily('netwalk');
  assert.deepEqual(toasts, []);
});

test('overlapping daily selections only announce the latest challenge', async t => {
  const ready = {};
  const { daily, toasts } = await setup(t, id => new Promise(resolve => { ready[id] = resolve; }));
  const first = daily.startDaily('netwalk');
  const second = daily.startDaily('kenken');
  ready.kenken(true);
  await second;
  ready.netwalk(true);
  await first;
  assert.equal(toasts.length, 1);
  assert.match(toasts[0], /kenken/);
});
