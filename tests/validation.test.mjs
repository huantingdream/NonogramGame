import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreSchema, configurations, filterSchema, playSchema } from '../shared/validation.js';
const base={game:'nonogram',size:5,difficulty:'easy',elapsedSeconds:30,puzzleId:4,puzzleSeed:4};
test('server score schema rejects forged identity, malformed metrics and invalid combinations',()=>{
 for(const value of [{...base,uid:'other'},{...base,nickname:'forged'},{...base,elapsedSeconds:0},{...base,elapsedSeconds:2.5},{...base,size:305},{...base,puzzleSeed:-1},{...base,points:3},{...base,game:'aim',size:330,hits:2,shots:1,averageMs:2}]) assert.equal(scoreSchema.safeParse(value).success,false);
 for(const [game,sizes] of Object.entries(configurations)) for(const size of sizes) {
  const s={...base,game,size,difficulty:['nonogram','sudoku','minesweeper'].includes(game)?'easy':sizes.length===2&&size===sizes[0]?'easy':'normal'};
  if(game==='reaction')s.averageMs=220;
  if(game==='aim')Object.assign(s,{hits:2,shots:3,averageMs:400});
  if(['2048','watermelon','tetris'].includes(game))s.points=100;
  assert.equal(scoreSchema.safeParse(s).success,true,JSON.stringify(s));
 }
});

test('Sokoban scores, personal plays and leaderboard filters use the same six level codes', () => {
  function accepted(size, difficulty) {
    const filter = { game: 'sokoban', size, difficulty };
    const score = { ...base, ...filter };
    const play = { ...filter, id: crypto.randomUUID(), elapsedSeconds: 30, gameOver: false, ts: Date.now() };
    return [filterSchema.safeParse(filter), scoreSchema.safeParse(score), playSchema.safeParse(play)].map(result => result.success);
  }
  for (const size of [901,902,903,904,905,906]) assert.deepEqual(accepted(size, 'normal'), [true,true,true]);
  for (const [size, difficulty] of [[900,'normal'],[907,'normal'],[901,'easy'],[906,'hard']]) {
    assert.deepEqual(accepted(size, difficulty), [false,false,false]);
  }
});
