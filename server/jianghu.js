import { randomInt, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { act, upgradeSave, validSave } from '../shared/jianghu/index.js';
import { describeJourney } from '../shared/jianghu/lobby-preview.js';

const id = z.string().min(1).max(100);
const step = z.number().int().nonnegative();
const actionSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('drawFate'), step: step.optional() }),
  z.strictObject({ type: z.literal('acceptFate'), step: step.optional() }),
  z.strictObject({ type: z.literal('roadChoice'), step, choiceId: id }),
  z.strictObject({ type: z.literal('roadContinue'), step }),
  z.strictObject({ type: z.literal('roadEquip'), step: step.optional(), itemId: id }),
  z.strictObject({ type: z.literal('create'), sectId: id }),
  z.strictObject({ type: z.literal('dispatch'), routeId: id, leadId: id.optional() }),
  z.strictObject({ type: z.literal('switchCase'), caseId: z.enum(['escort', 'theatre']) }),
  z.strictObject({ type: z.literal('train'), talents: z.array(id).max(4) }),
  z.strictObject({ type: z.literal('equip'), itemId: id }),
  z.strictObject({ type: z.literal('choose'), tripId: id, step: z.number().int().nonnegative(), choiceId: id }),
  z.strictObject({ type: z.literal('settle'), tripId: id }),
  z.strictObject({ type: z.literal('readReport'), tripId: id }),
  z.strictObject({ type: z.literal('import'), save: z.record(z.string(), z.unknown()) })
]);
const command = z.strictObject({
  accountId: z.string().min(1).max(128),
  actionId: z.uuid(),
  revision: z.number().int().nonnegative().max(4294967295),
  action: actionSchema
});

export function registerJianghu(app, { pool, requireUser, fail }) {
  const load = async userId => {
    const [rows] = await pool.execute(
      'SELECT revision, last_action_id AS actionId, save_data AS save FROM jianghu_saves WHERE user_id=?',
      [userId]
    );
    if (!rows.length) return { revision: 0, save: null };
    const record = rows[0];
    return { ...record, save: upgradeSave(record.save) };
  };
  const snapshot = (record, accountId) => ({ accountId, save: record.save, revision: record.revision,
    preview: describeJourney(record.save), serverNow: Date.now() });
  const conflict = () => fail(409, 'jianghu/conflict', '另一处已更新了这份江湖存档，已重新读取。');

  app.get('/api/me/jianghu', async request => {
    const user = await requireUser(request);
    return snapshot(await load(user.id), user.id);
  });

  // An imported road journal may carry a complete previous-generation save.
  app.post('/api/me/jianghu/actions', { bodyLimit: 256 * 1024 }, async request => {
    const user = await requireUser(request);
    const parsed = command.safeParse(request.body);
    if (!parsed.success) throw fail(400, 'jianghu/invalid-action', '江湖操作格式无效，请刷新后重试。');
    const { accountId, actionId, revision, action } = parsed.data;
    if (action.type === 'import' && action.save.version !== 4 && Buffer.byteLength(JSON.stringify(parsed.data)) > 32 * 1024) {
      throw fail(413, 'jianghu/oversized-save', '这份江湖存档超过可导入的大小。');
    }
    if (accountId !== user.id) throw fail(409, 'jianghu/account-changed', '登录账号已切换，请重新打开江湖。');
    const current = await load(user.id);
    if (current.actionId === actionId || (action.type === 'import' && current.save)) return snapshot(current, user.id);
    if (revision !== current.revision) throw conflict();

    let next;
    if (action.type === 'import') {
      if (!validSave(action.save)) throw fail(400, 'jianghu/invalid-save', '本机江湖存档格式不完整，无法导入。');
      next = upgradeSave(action.save);
    } else if (action.type === 'settle') {
      // A tab running the previous release can still return its original journey.
      if (!current.save?.trip && current.save?.lastReport?.tripId === action.tripId) return snapshot(current, user.id);
      throw fail(409, 'jianghu/update', '江湖已更新，请刷新后亲自推进这一趟冒险。');
    } else {
      try {
        next = act(current.save, action, { now: Date.now(), tripId: randomUUID(), seed: randomInt(0x100000000) });
      } catch (error) {
        if (error.code && error.status) throw fail(error.status, error.code, error.message);
        throw error;
      }
    }
    if (next === current.save) return snapshot(current, user.id);
    let changed = false;
    if (!revision) {
      try {
        await pool.execute('INSERT INTO jianghu_saves (user_id,revision,last_action_id,save_data) VALUES (?,1,?,?)',
          [user.id, actionId, JSON.stringify(next)]);
        changed = true;
      } catch (error) {
        if (error.code !== 'ER_DUP_ENTRY') throw error;
      }
    } else {
      const [result] = await pool.execute('UPDATE jianghu_saves SET save_data=?,revision=revision+1,last_action_id=? WHERE user_id=? AND revision=?',
        [JSON.stringify(next), actionId, user.id, revision]);
      changed = result.affectedRows === 1;
    }
    if (changed) return snapshot({ revision: revision + 1, save: next }, user.id);
    const winner = await load(user.id);
    if (winner.actionId === actionId || (action.type === 'import' && winner.save)) return snapshot(winner, user.id);
    throw conflict();
  });
}
