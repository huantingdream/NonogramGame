import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { CQB_ART, cqbArtUrl } from '../src/cqb/art/catalog.js';

test('CQB art resolves beneath the same asset directory in both builds', () => {
  assert.equal(cqbArtUrl('cover.webp'), '/assets/cqb/cover.webp');
  assert.equal(cqbArtUrl('models/站姿.glb', '/cqb/'), '/cqb/assets/cqb/models/%E7%AB%99%E5%A7%BF.glb');
});

test('every configured art file stays inside the CQB directory and exists', () => {
  const paths = [
    CQB_ART.cover.file,
    ...Object.values(CQB_ART.icons),
    ...Object.values(CQB_ART.textures),
    ...Object.values(CQB_ART.models).flatMap(group => Object.values(group).map(model => model?.file)),
  ].filter(file => file != null);

  const publicRoot = new URL('../public/', import.meta.url).href;
  for (const file of paths) {
    const url = cqbArtUrl(file, publicRoot);
    assert.ok(url, `Invalid CQB art path ${file}`);
    assert.ok(existsSync(new URL(url)), `Missing CQB art file ${file}`);
  }
  for (const file of [null, '', '/models/wall.glb', '../wall.glb', 'models/../wall.glb', 'https://example.test/wall.glb']) {
    assert.equal(cqbArtUrl(file), null);
  }
});
