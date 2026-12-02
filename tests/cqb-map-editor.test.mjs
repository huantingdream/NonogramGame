import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAPS, tileAt } from '../src/cqb/maps.js';
import {
  createCustomMap, paintCustomTile, readCustomMaps, rectBetween, setDeploymentZone, validateCustomMap, writeCustomMaps,
} from '../src/cqb/map-editor.js';

test('new maps and built-in copies have valid, independent tile and deployment data', () => {
  assert.deepEqual(validateCustomMap(createCustomMap()), []);
  for (const template of MAPS) {
    const copy = createCustomMap(template);
    assert.notEqual(copy.id, template.id);
    assert.deepEqual(copy.tiles, template.tiles);
    assert.deepEqual(copy.deployment, template.deployment);
    assert.notEqual(copy.tiles[0], template.tiles[0]);
    assert.notEqual(copy.deployment.team[0], template.deployment.team[0]);
    assert.deepEqual(validateCustomMap(copy), []);
  }
});

test('painted barriers and deployment edits cannot make a saved map unplayable', () => {
  let draft = createCustomMap();
  for (let y = 0; y < draft.height; y++) {
    draft = paintCustomTile(draft, { x: 6, y }, 'type', 'wall');
  }
  assert.ok(validateCustomMap(draft).includes('所有通行地板需要相连。'));
  draft = paintCustomTile(draft, { x: 6, y: 4 }, 'type', 'floor');
  assert.equal(tileAt(draft, 6, 4).detail, undefined);
  assert.deepEqual(validateCustomMap(draft), []);

  const [left, top, right, bottom] = draft.deployment.team[0];
  const rectangle = rectBetween({ x: right, y: bottom }, { x: left, y: top });
  assert.deepEqual(rectangle, draft.deployment.team[0]);
  const overlapping = setDeploymentZone(draft, 'team', 1, rectangle);
  assert.ok(validateCustomMap(overlapping).includes('分组部署区的通行地板不能重叠。'));
  const tooSmall = setDeploymentZone(draft, 'ffa', 0, [0, 0, 0, 0]);
  assert.ok(validateCustomMap(tooSmall).includes('乱斗部署区 1 至少需要 2 块通行地板。'));
  assert.deepEqual(validateCustomMap(draft), []);
});

test('custom map storage preserves edits and discards malformed records', () => {
  const storage = {
    value: null,
    getItem() { return this.value; },
    setItem(_, next) { this.value = next; },
  };
  let draft = { ...createCustomMap(), name: '本地训练场' };
  draft = paintCustomTile(draft, { x: 8, y: 5 }, 'zone', 'indoor');
  draft = paintCustomTile(draft, { x: 8, y: 5 }, 'type', 'half');
  assert.equal(writeCustomMaps([draft], storage), true);
  assert.deepEqual(readCustomMaps(storage), [draft]);
  assert.equal(createCustomMap(draft).id, draft.id);
  storage.value = JSON.stringify({ version: 1, maps: [{ ...draft, tiles: [] }, draft, null] });
  assert.deepEqual(readCustomMaps(storage), [draft]);
  assert.equal(writeCustomMaps([{ ...draft, name: '' }], storage), false);
  assert.deepEqual(readCustomMaps({ getItem() { throw Error('Storage disabled'); } }), []);
});
