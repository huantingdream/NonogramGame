import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../server/app.js';

test('navigation assets never spend the API request quota; API requests still share its limit', async t => {
  const app = await buildApp({ pool: {}, staticRoot: fileURLToPath(new URL('../public/', import.meta.url)) });
  t.after(() => app.close());
  for (let count = 0; count < 122; count++) {
    assert.equal((await app.inject('/assets/icons/logo.svg')).statusCode, 200);
  }
  for (let count = 0; count < 120; count++) {
    assert.equal((await app.inject('/api/auth/me')).statusCode, 200);
  }
  assert.equal((await app.inject('/api/auth/me')).statusCode, 429);
  assert.equal((await app.inject('/assets/icons/logo.svg')).statusCode, 200);
});
