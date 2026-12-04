import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import {advance, newMatch, newPlayer, ROUND, tickCount} from './game.mjs';
import {roomApi} from './rooms.mjs';

const roomSchema = await readFile('drizzle/0000_rooms.sql','utf8');
function fixture(){
  const sqlite=new DatabaseSync(':memory:');
  sqlite.exec(roomSchema);
  const db={prepare(sql){const stmt=sqlite.prepare(sql);return {bind(...values){return {
    first:async()=>stmt.get(...values),run:async()=>({meta:{changes:stmt.run(...values).changes}})
  };}};}};
  const send=async(action, player, extra={})=>{
    const body={code:player?.code,token:player?.token,...extra};
    const response=await roomApi(new Request('https://example.test/api/'+action,{
      method:'POST',body:JSON.stringify(body)
    }),db);
    return {status:response.status,...await response.json()};
  };
  const fill=async(mode,count)=>{
    const host=await send('create',null,{mode});
    return [host,...await Promise.all(Array.from({length:count-1},()=>send('join',null,{code:host.code})))];
  };
  const mutate=(code,update)=>{
    const room=JSON.parse(sqlite.prepare('SELECT state FROM rooms WHERE code=?').get(code).state);
    update(room);
    sqlite.prepare('UPDATE rooms SET state=? WHERE code=?').run(JSON.stringify(room),code);
  };
  return {send,fill,mutate};
}

test('race room supports eight clients, locks the roster, and ranks the standings',async()=>{
  const {send,fill,mutate}=fixture();
  const players=await fill('race',8);
  assert(players.every(p=>p.status===200));
  assert.equal(new Set(players.map(p=>p.seat)).size,8);
  const [host,guest]=players;
  assert.equal((await send('join',null,{code:host.code})).status,409);
  assert.equal((await send('start',guest)).status,403);
  assert.equal((await send('start',host)).status,409);
  const readies=await Promise.all(players.map(p=>send('ready',p)));
  assert(readies.every(p=>p.status===200));
  const round=await send('start',host);
  assert.equal(round.match.seats.length,8);
  assert.equal((await send('join',null,{code:host.code})).status,409);
  assert.equal((await send('join',guest)).status,200);
  mutate(host.code,room=>{
    room.match.start=Date.now()-ROUND;
    room.match.tick=tickCount(ROUND)-1;
    room.players[0].game.stage=4;
    room.players[1].game.stage=5;
    room.players[2].game.stage=4;
    for(const p of room.players) p.game.charge=30;
  });
  const result=await send('sync',host,{direction:0});
  assert.equal(result.match.winner,guest.seat);
  assert.deepEqual(result.match.placements.map(p=>p.rank),[1,2,2,4,4,4,4,4]);
  assert.equal((await send('leave',guest)).players.find(p=>p.seat===guest.seat).left,true);
});

test('Soggy Biscuit stays live after a finisher and gives all tied last places a badge',()=>{
  const players=Array.from({length:4},(_,i)=>({seat:i+1,game:newPlayer(),direction:0,lease:0}));
  const match=newMatch(0,[1,2,3,4],'biscuit');
  const room={players,match};
  Object.assign(players[0].game,{stage:7,charge:209});
  players[0].direction=1;
  players[0].lease=10_000;
  advance(room,match.start+100);
  assert.equal(players[0].game.result,'complete');
  assert.equal(match.ended,false);
  Object.assign(players[1].game,{stage:8,result:'complete',finishedAt:25});
  advance(room,match.start+ROUND);
  assert.equal(match.winner,1);
  assert.deepEqual(match.placements.map(p=>p.rank),[1,2,3,3]);
  assert.deepEqual(match.biscuit,[3,4]);
});

test('five-player tournament resolves byes, replays a tied pairing and crowns a champion',async()=>{
  const {send,fill,mutate}=fixture();
  const players=await fill('tournament',5);
  const host=players[0];
  for(const p of players) await send('ready',p);
  const started=await send('start',host);
  assert.equal(started.bracket.rounds.length,3);
  assert.equal(started.bracket.rounds[0][0].winner,1);
  const contestants=started.match.seats.map(seat=>players.find(p=>p.seat===seat));
  const spectator=players.find(p=>!started.match.seats.includes(p.seat));
  assert.equal((await send('join',null,{code:host.code})).status,409);
  assert.equal((await send('sync',spectator,{direction:1})).match.seats.length,2);
  function expire(winner){
    mutate(host.code,room=>{
      room.match.start=Date.now()-ROUND;
      room.match.tick=tickCount(ROUND)-1;
      for(const player of room.players.filter(p=>room.match.seats.includes(p.seat))){
        player.game.stage=player.seat===winner?4:0;
        player.game.charge=30;
        player.direction=0;
      }
    });
  }
  expire(null);
  const tie=await send('sync',spectator,{direction:0});
  const {round,index}=tie.bracket.current;
  assert.equal(tie.bracket.rounds[round][index].replays,1);
  assert.equal((await send('ready',spectator)).status,409);
  await send('ready',contestants[0]);
  let state=await send('ready',contestants[1]);
  let played=0;
  while(!state.bracket.ended){
    assert(++played<=4);
    const winner=state.match.seats[0];
    expire(winner);
    state=await send('sync',host,{direction:0});
    if(state.bracket.ended){
      assert.equal(state.bracket.champion,winner);
      break;
    }
    const next=state.bracket.current;
    const nextPlayers=state.bracket.rounds[next.round][next.index].seats.map(seat=>players.find(p=>p.seat===seat));
    await send('ready',nextPlayers[0]);
    state=await send('ready',nextPlayers[1]);
    assert.equal(state.match.ended,false);
  }
  assert.equal(played,4);
});

test('a tournament forfeit advances the opponent during the countdown',async()=>{
  const {send,fill}=fixture();
  const players=await fill('tournament',4);
  const host=players[0];
  for(const p of players) await send('ready',p);
  const started=await send('start',host);
  const [winner,withdrawn]=started.match.seats;
  const result=await send('leave',players.find(p=>p.seat===withdrawn));
  assert.equal(result.match.winner,winner);
  assert.equal(result.match.ended,true);
  assert.equal(result.bracket.rounds[0][0].winner,winner);
});

test('private rooms require the code, preserve nicknames, and allow token-based reconnection',async()=>{
  const {send,mutate}=fixture();
  const accessCode='test-room-passphrase';
  for(const mode of ['duel','race','biscuit','tournament']){
    const host=await send('create',null,{mode,nickname:'  Arcade Host  ',accessCode});
    assert.equal(host.status,200);
    assert.equal(host.protected,true);
    assert.equal(host.players[0].nickname,'Arcade Host');
    const invite={code:host.code};
    assert.equal((await send('join',invite)).status,401);
    assert.equal((await send('join',invite,{accessCode:'wrong-test-code'})).status,401);
    const guest=await send('join',invite,{accessCode,nickname:'Runner'});
    assert.equal(guest.status,200);
    assert.equal(guest.players[1].nickname,'Runner');
    assert.equal(guest.players[0].token,undefined);
    assert(!JSON.stringify(guest).includes(accessCode));
    mutate(host.code,room=>{
      assert.equal(room.access.salt.length,16);
      assert.equal(room.access.hash.length,32);
      assert(!JSON.stringify(room).includes(accessCode));
    });
    const reconnect=await send('join',guest);
    assert.equal(reconnect.status,200);
    assert.equal(reconnect.token,guest.token);
    assert.equal(reconnect.seat,guest.seat);
  }
  assert.equal((await send('create',null,{accessCode:'short'})).status,400);
  assert.equal((await send('create',null,{nickname:'invalid\nname'})).status,400);
});

test('parallel access-code attempts are bounded and throttling expires',async()=>{
  const {send,mutate}=fixture();
  const host=await send('create',null,{mode:'race',accessCode:'correct-test-code'});
  const invite={code:host.code};
  const results=await Promise.all(Array.from({length:12},(_,i)=>
    send('join',invite,{accessCode:'incorrect-'+i})));
  assert.equal(results.filter(result=>result.status===401).length,10);
  assert.equal(results.filter(result=>result.status===429).length,2);
  assert.equal((await send('join',host)).status,200);
  mutate(host.code,room=>{
    assert.equal(room.players.length,1);
    assert.equal(room.access.attempts.length,10);
    room.access.attempts=room.access.attempts.map(time=>time-61_000);
  });
  assert.equal((await send('join',invite,{accessCode:'correct-test-code'})).status,200);
});

test('Spin the Bottle chooses two distinct players, scores once, and crowns a winner at five',async()=>{
  const {send,fill,mutate}=fixture();
  const players=await fill('bottle',4);
  const host=players[0];
  assert(players.every(p=>p.status===200));
  for(const p of players) await send('ready',p);
  assert.equal((await send('start',players[1])).status,403);
  let spin=await send('start',host);
  assert.equal(spin.bottle.target,5);
  let hostWins=0;
  for(let round=1;round<=11;round++){
    const seats=spin.match.seats;
    assert.equal(new Set(seats).size,2);
    assert.equal(spin.bottle.round,round);
    const watcher=players.find(p=>!seats.includes(p.seat));
    assert.deepEqual((await send('sync',watcher,{direction:1})).match.seats,seats);
    assert.equal((await send('start',host)).status,409);
    // Let the host win each of their turns. The other duels are draws.
    const win=seats.includes(host.seat);
    if(win)hostWins++;
    mutate(host.code,room=>{
      room.match.start=Date.now()-ROUND;
      room.match.tick=tickCount(ROUND)-1;
      for(const p of room.players.filter(p=>seats.includes(p.seat))){
        p.game.stage=win&&p.seat===host.seat?4:1;
        p.game.charge=30;
      }
    });
    const scored=await send('sync',host);
    assert.equal(scored.bottle.scores[host.seat]??0,hostWins);
    assert.equal((await send('sync',watcher)).bottle.scores[host.seat]??0,hostWins);
    if (round%2===0) assert(players.every(p=>scored.bottle.appearances[p.seat]===round/2));
    if (hostWins===5) {
      assert.equal(scored.bottle.champion,host.seat);
      for(const p of players) await send('ready',p);
      const restart=await send('start',host);
      assert.equal(restart.bottle.champion,null);
      assert.deepEqual(restart.bottle.scores,{});
      assert.equal(restart.bottle.round,1);
      return;
    }
    spin=await send('start',host);
  }
  assert.fail('The balanced selection did not give the host five turns.');
});
