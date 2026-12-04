import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import {advance,newMatch,newPlayer,step,tickCount,ROUND,SOLO_ROUND} from './game.mjs';
import {roomApi} from './rooms.mjs';

// Traces captured from the original $31F0 interrupt handler with the
// starting register values set by BASIC line 460 and keyboard input in $CB.
// Values are stage, position (in four-pixel steps), charge, exertion, warning, ended.
const reference = JSON.parse(await readFile('test/fixtures/stroker-c64-traces.json','utf8'));
for (const [name, trace] of Object.entries(reference)) {
  test('matches the C64 binary: '+name,()=>{
    const p=newPlayer();
    const actual=trace.directions.map(direction=>{
      step(p,direction);
      return [p.stage,p.position,p.charge,p.exertion,Number(p.warning),Number(!!p.result)];
    });
    assert.deepEqual(actual,trace.states);
  });
}

test('classic solo uses 372 input ticks and online rounds use 1080',()=>{
  assert.equal(tickCount(SOLO_ROUND),372);
  assert.equal(tickCount(SOLO_ROUND-1),371);
  assert.equal(tickCount(ROUND),1080);
  assert.equal(tickCount(ROUND,100),900);
});

test('C64 cadence can reach all eight stages',()=>{
  const p=newPlayer();
  for(let tick=0;tick<900&&!p.result;tick++){
    const burst=Math.floor(tick/8);
    step(p,tick%8<4?(burst%2===0?1:-1):0);
  }
  assert.equal(p.result,'complete');
});

test('two players join, ready, sync, finish and rematch',async()=>{
  const sqlite=new DatabaseSync(':memory:');
  sqlite.exec(await readFile('drizzle/0000_rooms.sql','utf8'));
  const db={prepare(sql){const s=sqlite.prepare(sql);return {bind(...p){return {
    first:async()=>s.get(...p),run:async()=>({meta:{changes:s.run(...p).changes}})
  };}};}};
  const call=async(operation,data)=>{
    const request=new Request('https://example.test/api/'+operation,{method:'POST',body:JSON.stringify(data||{})});
    const r=await roomApi(request,db);
    return [r.status,await r.json()];
  };
  const [,one]=await call('create');
  const [,two]=await call('join',{code:one.code});
  assert.equal(one.seat,1);assert.equal(two.seat,2);
  assert.equal(two.players.length,2);
  assert.equal((await call('join',{code:one.code}))[0],409);
  assert.equal((await call('sync',{code:one.code,token:'other'}))[0],403);
  const send=(op,p,extra)=>call(op,{code:p.code,token:p.token,...extra});
  await Promise.all([send('ready',one),send('ready',two)]);
  const [,started]=await send('sync',one,{direction:1});
  assert(started.match.start>started.now);
  const row=sqlite.prepare('SELECT state FROM rooms WHERE code=?').get(one.code);
  const room=JSON.parse(row.state);
  room.match=newMatch(100);
  room.players[0].game.stage=3;
  room.players[0].game.charge=250;
  room.match.tick=tickCount(ROUND)-1;
  advance(room,room.match.start+90000);
  assert.equal(room.match.winner,1);
  assert.equal(room.match.ended,true);
  sqlite.prepare('UPDATE rooms SET state=? WHERE code=?').run(JSON.stringify(room),one.code);
  await send('ready',one);
  const [,rematch]=await send('ready',two);
  assert.equal(rematch.match.ended,false);
  assert.equal(rematch.players[0].game.stage,1);
  await send('leave',two);
  const [,after]=await send('sync',one,{direction:0});
  assert.equal(after.players.length,1);
  assert.equal(after.match,null);
});
