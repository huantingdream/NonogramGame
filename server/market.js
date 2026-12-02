import { randomBytes, randomInt } from 'node:crypto';
import { z } from 'zod';
import {
  MARKET_MAX_BID, MARKET_ROUNDS, MARKET_STALL_IDS, addMarketMember, advanceMarket,
  createMarket, projectMarket, startMarket, submitMarketBid
} from '../shared/market.js';

const codes = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const codeLength = 10;
const codePattern = new RegExp(`^[${codes}]{${codeLength}}$`);
const accountId = z.string().min(1).max(128).optional();
const createSchema = z.strictObject({ capacity: z.number().int().min(2).max(4), accountId });
const roomActionSchema = z.strictObject({ accountId });
const bidSchema = z.strictObject({ round: z.number().int().min(1).max(MARKET_ROUNDS),
  stallId: z.enum(MARKET_STALL_IDS), amount: z.number().int().min(0).max(MARKET_MAX_BID),
  actionId: z.uuid().transform(value => value.toLowerCase()), accountId });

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

export function registerMarket(app, { pool, requireUser, fail }) {
  const missingRoom = () => fail(404, 'market/room-not-found', '没有找到这间夜市房。');

  function requestCode(request) {
    const code = request.params.code.toUpperCase();
    if (!codePattern.test(code)) throw missingRoom();
    return code;
  }

  function parseAction(schema, request, user) {
    const parsed = schema.safeParse(request.body ?? {});
    if (!parsed.success) throw fail(400, 'market/invalid-request', '提交格式有误，请刷新页面后重试。');
    if (parsed.data.accountId && parsed.data.accountId !== user.id) {
      throw fail(409, 'market/account-changed', '登录账号已切换，请重新打开房间。');
    }
    return parsed.data;
  }

  function loadRoom(code, userId, change) {
    return transaction(pool, async connection => {
      // Serialize room updates, including deadline settlement and its resulting scores.
      const [[room]] = await connection.execute('SELECT code, capacity, host_id AS hostId, state FROM market_rooms WHERE code=? FOR UPDATE', [code]);
      if (!room) throw missingRoom();
      const now = Date.now();
      const saved = readState(room);
      const state = advanceMarket(saved, now);
      const next = await change(state, room, connection, now);
      if (next !== saved) {
        await connection.execute('UPDATE market_rooms SET state=? WHERE code=?', [JSON.stringify(next), code]);
      }
      return projectMarket(next, room, userId, now);
    });
  }

  function preview(state, userId) {
    if (state.status !== 'waiting' && !isMember(state, userId)) throw missingRoom();
    return state;
  }

  app.get('/api/market/rooms', async request => {
    const user = await requireUser(request);
    const [records] = await pool.execute(`SELECT r.code, r.capacity, r.host_id AS hostId, r.state
      FROM market_members m JOIN market_rooms r ON r.code=m.room_code
      WHERE m.user_id=?
      ORDER BY JSON_UNQUOTE(JSON_EXTRACT(r.state, '$.status')) = 'finished', r.updated_at DESC, r.code
      LIMIT 30`, [user.id]);
    const now = Date.now();
    const rooms = await Promise.all(records.map(record => {
      const state = readState(record);
      if (state.status === 'playing' && now >= state.deadline) {
        return loadRoom(record.code, user.id, current => preview(current, user.id));
      }
      return projectMarket(state, record, user.id, now);
    }));
    return { rooms };
  });

  app.post('/api/market/rooms', async (request, reply) => {
    const user = await requireUser(request);
    const { capacity } = parseAction(createSchema, request, user);
    const state = createMarket(player(user), randomInt(MARKET_STALL_IDS.length));
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = Array.from(randomBytes(codeLength), byte => codes[byte % codes.length]).join('');
      try {
        await transaction(pool, async connection => {
          await connection.execute('INSERT INTO market_rooms (code, host_id, capacity, state) VALUES (?,?,?,?)',
            [code, user.id, capacity, JSON.stringify(state)]);
          await connection.execute('INSERT INTO market_members (room_code, user_id) VALUES (?,?)', [code, user.id]);
        });
        reply.code(201);
        return { room: projectMarket(state, { code, capacity, hostId: user.id }, user.id, Date.now()) };
      } catch (error) {
        if (error.code !== 'ER_DUP_ENTRY') throw error;
      }
    }
    throw fail(503, 'market/create-unavailable', '暂时无法创建夜市房，请稍后重试。');
  });

  app.get('/api/market/rooms/:code', async request => {
    const user = await requireUser(request);
    return { room: await loadRoom(requestCode(request), user.id, state => preview(state, user.id)) };
  });

  app.post('/api/market/rooms/:code/join', async request => {
    const user = await requireUser(request);
    parseAction(roomActionSchema, request, user);
    return { room: await loadRoom(requestCode(request), user.id, async (state, room, connection) => {
      if (isMember(state, user.id)) return state;
      if (state.status !== 'waiting') throw fail(409, 'market/room-started', '这间夜市已经开张。');
      if (state.members.length >= room.capacity) throw fail(409, 'market/room-full', '这间夜市已经坐满了。');
      await connection.execute('INSERT INTO market_members (room_code, user_id) VALUES (?,?)', [room.code, user.id]);
      return addMarketMember(state, player(user));
    }) };
  });

  app.post('/api/market/rooms/:code/start', async request => {
    const user = await requireUser(request);
    parseAction(roomActionSchema, request, user);
    return { room: await loadRoom(requestCode(request), user.id, (state, room, connection, now) => {
      if (room.hostId !== user.id) throw fail(403, 'market/host-only', '由房主开张。');
      if (state.status !== 'waiting') return state;
      if (state.members.length < 2) throw fail(409, 'market/not-ready', '至少两人到场才能开张。');
      return startMarket(state, now);
    }) };
  });

  app.post('/api/market/rooms/:code/bid', async request => {
    const user = await requireUser(request);
    const { round, stallId, amount, actionId } = parseAction(bidSchema, request, user);
    return { room: await loadRoom(requestCode(request), user.id, (state, room, connection, now) => {
      if (!isMember(state, user.id)) throw fail(403, 'market/not-member', '请先加入这间夜市房。');
      return submitMarketBid(state, { playerId: user.id, round, stallId, amount, actionId }, now);
    }) };
  });
}
