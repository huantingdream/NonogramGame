import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import {
  DUEL_CLASS_IDS, DUEL_MOVE_IDS, addDuelMember, advanceDuel,
  createDuel, projectDuel, selectDuelClass, startDuel, submitDuelMove
} from '../shared/duel.js';

const codeAlphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const codeLength = 10;
const codePattern = new RegExp(`^[${codeAlphabet}]{${codeLength}}$`);
const accountId = z.string().min(1).max(128).optional();
const roomActionSchema = z.strictObject({ accountId });
const classSchema = z.strictObject({ classId: z.enum(DUEL_CLASS_IDS), accountId });
const moveSchema = z.strictObject({
  round: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  move: z.enum(DUEL_MOVE_IDS),
  actionId: z.uuid().transform(value => value.toLowerCase()),
  accountId
});

const readState = row => typeof row.state === 'string' ? JSON.parse(row.state) : row.state;
const player = user => ({ id: user.id, name: user.display_name });
const isMember = (state, userId) => state.members.some(member => member.id === userId);

async function transaction(pool, work) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    try {
      const result = await work(connection);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  } finally {
    connection.release();
  }
}

export function registerDuel(app, { pool, requireUser, fail }) {
  const missingRoom = () => fail(404, 'duel/room-not-found', '没有找到这间切磋房。');

  function requestCode(request) {
    const code = request.params.code.toUpperCase();
    if (!codePattern.test(code)) throw missingRoom();
    return code;
  }

  function parseAction(schema, request, user) {
    const parsed = schema.safeParse(request.body ?? {});
    if (!parsed.success) throw fail(400, 'duel/invalid-request', '提交格式有误，请刷新页面后重试。');
    if (parsed.data.accountId && parsed.data.accountId !== user.id) {
      throw fail(409, 'duel/account-changed', '登录账号已切换，请重新打开房间。');
    }
    return parsed.data;
  }

  function loadRoom(code, userId, change) {
    return transaction(pool, async connection => {
      // The same lock covers deadline settlement, selection, joining and the simultaneous reveal.
      const [[room]] = await connection.execute('SELECT code, host_id AS hostId, state FROM duel_rooms WHERE code=? FOR UPDATE', [code]);
      if (!room) throw missingRoom();
      const now = Date.now();
      const saved = readState(room);
      const state = advanceDuel(saved, now);
      const next = await change(state, room, connection, now);
      if (next !== saved) {
        await connection.execute('UPDATE duel_rooms SET state=? WHERE code=?', [JSON.stringify(next), code]);
      }
      return projectDuel(next, room, userId, now);
    });
  }

  function preview(state, userId) {
    if (state.status !== 'waiting' && !isMember(state, userId)) throw missingRoom();
    return state;
  }

  app.get('/api/duel/rooms', async request => {
    const user = await requireUser(request);
    const [records] = await pool.execute(`SELECT r.code, r.host_id AS hostId, r.state
      FROM duel_members m JOIN duel_rooms r ON r.code=m.room_code
      WHERE m.user_id=?
      ORDER BY JSON_UNQUOTE(JSON_EXTRACT(r.state, '$.status')) = 'finished', r.updated_at DESC, r.code
      LIMIT 30`, [user.id]);
    const now = Date.now();
    const rooms = await Promise.all(records.map(record => {
      const state = readState(record);
      if (state.status === 'playing' && now >= state.deadline) {
        return loadRoom(record.code, user.id, current => preview(current, user.id));
      }
      return projectDuel(state, record, user.id, now);
    }));
    return { rooms };
  });

  app.post('/api/duel/rooms', async (request, reply) => {
    const user = await requireUser(request);
    parseAction(roomActionSchema, request, user);
    const state = createDuel(player(user));
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = Array.from(randomBytes(codeLength), byte => codeAlphabet[byte % codeAlphabet.length]).join('');
      try {
        await transaction(pool, async connection => {
          await connection.execute('INSERT INTO duel_rooms (code, host_id, state) VALUES (?,?,?)',
            [code, user.id, JSON.stringify(state)]);
          await connection.execute('INSERT INTO duel_members (room_code, user_id) VALUES (?,?)', [code, user.id]);
        });
        reply.code(201);
        return { room: projectDuel(state, { code, hostId: user.id }, user.id, Date.now()) };
      } catch (error) {
        if (error.code !== 'ER_DUP_ENTRY') throw error;
      }
    }
    throw fail(503, 'duel/create-unavailable', '暂时无法开设切磋房，请稍后重试。');
  });

  app.get('/api/duel/rooms/:code', async request => {
    const user = await requireUser(request);
    return { room: await loadRoom(requestCode(request), user.id, state => preview(state, user.id)) };
  });

  app.post('/api/duel/rooms/:code/join', async request => {
    const user = await requireUser(request);
    parseAction(roomActionSchema, request, user);
    return { room: await loadRoom(requestCode(request), user.id, async (state, room, connection) => {
      if (isMember(state, user.id)) return state;
      if (state.status !== 'waiting') throw fail(409, 'duel/room-started', '这场切磋已经开始。');
      if (state.members.length >= 2) throw fail(409, 'duel/room-full', '这间擂台已经有两位侠客。');
      await connection.execute('INSERT INTO duel_members (room_code, user_id) VALUES (?,?)', [room.code, user.id]);
      return addDuelMember(state, player(user));
    }) };
  });

  app.post('/api/duel/rooms/:code/class', async request => {
    const user = await requireUser(request);
    const { classId } = parseAction(classSchema, request, user);
    return { room: await loadRoom(requestCode(request), user.id, state => {
      if (!isMember(state, user.id)) throw fail(403, 'duel/not-member', '请先加入这间切磋房。');
      return selectDuelClass(state, user.id, classId);
    }) };
  });

  app.post('/api/duel/rooms/:code/start', async request => {
    const user = await requireUser(request);
    parseAction(roomActionSchema, request, user);
    return { room: await loadRoom(requestCode(request), user.id, (state, room, connection, now) => {
      if (room.hostId !== user.id) throw fail(403, 'duel/host-only', '由房主发起切磋。');
      if (state.status !== 'waiting') return state;
      return startDuel(state, now);
    }) };
  });

  app.post('/api/duel/rooms/:code/move', async request => {
    const user = await requireUser(request);
    const { round, move, actionId } = parseAction(moveSchema, request, user);
    return { room: await loadRoom(requestCode(request), user.id, (state, room, connection, now) => {
      if (!isMember(state, user.id)) throw fail(403, 'duel/not-member', '请先加入这间切磋房。');
      return submitDuelMove(state, { playerId: user.id, round, move, actionId }, now);
    }) };
  });
}
