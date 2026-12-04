import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import {advance,newMatch,newPlayer,step} from './game.mjs';
import {roomApi} from './rooms.mjs';

test('C64 stage advances, warning, premature finish and decay',()=>{
  const p=newPlayer();
  for(let tick=0;tick<16;tick++) step(p,Math.floor(tick/4)%2===0?1:-1);
  assert.equal(p.stage,1);
  assert.equal(p.warning,true);
  for(let tick=0;tick<5;tick++) step(p,tick<4?1:-1);
  assert.equal(p.result,'too-fast');
  const q={...newPlayer(),stage:2,charge:4,warning:true,exertion:16};
  step(q,0);
  assert.equal(q.stage,1);
  assert.equal(q.charge,20);
  assert.equal(q.warning,false);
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
  room.match.tick=899;
  advance(room,room.match.start+90000);
  assert.equal(room.match.winner,1);
  assert.equal(room.match.ended,true);
  sqlite.prepare('UPDATE rooms SET state=? WHERE code=?').run(JSON.stringify(room),one.code);
  await send('ready',one);
  const [,rematch]=await send('ready',two);
  assert.equal(rematch.match.ended,false);
  assert.equal(rematch.players[0].game.stage,0);
  await send('leave',two);
  const [,after]=await send('sync',one,{direction:0});
  assert.equal(after.players.length,1);
  assert.equal(after.match,null);
});
