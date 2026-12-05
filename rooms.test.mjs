import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import {advance, newMatch, newPlayer, ROUND, STEP, tickCount} from './game.mjs';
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

test('Circle Jerk hands the shared cylinder clockwise without consuming charge in the handoff',()=>{
  const players=[1,2,3].map(seat=>({seat,game:newPlayer(),direction:1,lease:90000}));
  const match=newMatch(0,[1,2,3],'circle');
  const room={players,match};
  match.circle.game.charge=209;
  advance(room,match.start+STEP);
  assert.equal(match.circle.game.stage,2);
  assert.equal(match.circle.turn,2);
  assert.equal(players[1].direction,0);
  assert.equal(players[1].lease,0);
  const shared={...match.circle.game};
  advance(room,match.start+match.circle.untilTick*STEP);
  assert.deepEqual(match.circle.game,shared);
  Object.assign(match.circle.game,{stage:7,position:1,charge:209});
  players[1].direction=1;
  players[1].lease=90000;
  advance(room,match.start+(match.circle.untilTick+1)*STEP);
  assert.equal(match.circle.game.stage,8);
  assert.equal(match.circle.game.result,'complete');
  assert.equal(match.ended,true);
  assert.equal(match.winner,null);
});

test('Circle Jerk starts with three ready players, ignores input out of turn and passes on departure',async()=>{
  const {send,fill,mutate}=fixture();
  const [one,two,three]=await fill('circle',3);
  assert.deepEqual(one.limits,{min:3,max:8});
  for(const p of [one,two,three]) assert.equal((await send('ready',p)).status,200);
  const started=await send('start',one);
  assert.equal(started.status,200);
  assert.equal(started.match.circle.turn,one.seat);
  const spectator=await send('sync',two,{direction:-1});
  assert.equal(spectator.match.circle.turn,one.seat);
  assert.deepEqual(spectator.match.circle.game,started.match.circle.game);
  mutate(one.code,room=>assert.equal(room.players.find(p=>p.seat===two.seat).direction,0));
  const passed=await send('leave',one);
  assert.equal(passed.match.ended,false);
  assert.equal(passed.match.circle.turn,two.seat);
  assert(passed.match.circle.untilTick>passed.match.tick);
  const ended=await send('leave',two);
  assert.equal(ended.match.ended,true);
  assert.equal(ended.match.circle.game.result,'not-enough-players');
});

test('Circle Jerk ends for the whole group on timeout or overheating',()=>{
  for(const end of ['timeout','too-fast']){
    const match=newMatch(0,[1,2,3],'circle');
    const players=match.seats.map(seat=>({seat,game:newPlayer(),direction:0,lease:0}));
    let time=match.start+ROUND;
    if(end==='too-fast'){
      match.circle.game.exertion=20;
      players[0].lease=90000;
      players[0].direction=1;
      time=match.start+STEP;
    }
    advance({match,players},time);
    assert.equal(match.circle.game.result,end);
    assert.equal(match.ended,true);
  }
});

test('Relay hands off a shared team cylinder and resolves a team departure',async()=>{
  const {send,fill,mutate}=fixture();
  const players=await fill('relay',5);
  const [host]=players;
  await Promise.all(players.map(p=>send('ready',p)));
  assert.equal((await send('start',host)).status,409);
  await send('leave',players[4]);
  const start=await send('start',host);
  assert.equal(start.status,200);
  const [first,second]=start.match.relay;
  assert.equal(first.seats.length,2);
  const tick=Date.now()-1;
  mutate(host.code,room=>{
    room.match.start=tick-STEP;
    first.game.stage=2;
    first.game.charge=205;
    room.match.relay[0]=first;
    Object.assign(room.players.find(p=>p.seat===first.turn),{direction:1,lease:tick+1000});
  });
  const next=await send('sync',host);
  assert.equal(next.match.relay[0].turn,first.seats[1]);
  assert.equal(next.match.relay[0].game.stage,3);
  assert(next.match.relay[0].untilTick>next.match.tick);
  for(const seat of second.seats) {
    const result=await send('leave',players.find(p=>p.seat===seat));
    if(seat===second.seats[1]) {
      assert.equal(result.match.ended,true);
      assert.equal(result.match.winningTeam,0);
    }
  }
});

test('Premature Elimination carries survivors into a two-player final and scores inactivity',async()=>{
  const {send,fill,mutate}=fixture();
  const [host,second,third]=await fill('elimination',3);
  const players=[host,second,third];
  await Promise.all(players.map(p=>send('ready',p)));
  assert.equal((await send('start',host)).elimination.round,1);
  mutate(host.code,room=>{
    room.match.start=Date.now()-STEP*2;
    const first=room.players.find(p=>p.seat===host.seat);
    Object.assign(first.game,{stage:7,charge:205});
    Object.assign(first,{direction:1,lease:Date.now()+1000});
  });
  const result=await send('sync',host);
  assert.equal(result.match.eliminated,host.seat);
  assert.equal((await send('ready',host)).status,409);
  await Promise.all([second,third].map(p=>send('ready',p)));
  assert.equal((await send('start',host)).elimination.round,2);
  mutate(host.code,room=>{
    room.match.start=Date.now()-ROUND;
    room.match.tick=tickCount(ROUND)-1;
    room.match.moves[third.seat]=4;
  });
  const final=await send('sync',host);
  assert.equal(final.match.eliminated,second.seat);
  assert.equal(final.elimination.champion,third.seat);
  assert.equal(final.elimination.ended,true);
});

test('Premature Elimination replays simultaneous finishes and settles departures between rounds',async()=>{
  const {send,fill,mutate}=fixture();
  const [host,second,third]=await fill('elimination',3);
  await Promise.all([host,second,third].map(p=>send('ready',p)));
  await send('start',host);
  mutate(host.code,room=>{
    room.match.start=Date.now()-STEP*2;
    for(const p of room.players.filter(p=>p.seat!==third.seat)){
      Object.assign(p.game,{stage:7,charge:205});
      Object.assign(p,{direction:1,lease:Date.now()+1000});
    }
  });
  const replay=await send('sync',third);
  assert.equal(replay.match.eliminated,null);
  assert.equal(replay.elimination.seats.length,3);
  assert.equal((await send('leave',host)).elimination.ended,false);
  const final=await send('leave',second);
  assert.equal(final.elimination.ended,true);
  assert.equal(final.elimination.champion,third.seat);
});

async function bottleFixture(variant,count=3) {
  const {send,mutate}=fixture();
  const host=await send('create',null,{mode:'bottle',bottleVariant:variant});
  const players=[host,...await Promise.all(Array.from({length:count-1},()=>
    send('join',null,{code:host.code})))];
  await Promise.all(players.map(p=>send('ready',p)));
  return {send,mutate,players,host};
}

function setBottleWinner(mutate,host,seat) {
  mutate(host.code,room=>{
    room.match.ended=true;
    room.match.winner=seat;
  });
}

test('Classic Bottle and Bottle Roulette start distinct two-seat rounds',async()=>{
  for(const variant of ['classic','roulette']){
    const {send,host}=await bottleFixture(variant);
    const start=await send('start',host);
    assert.equal(start.bottle.variant,variant);
    assert.equal(new Set(start.match.seats).size,2);
    assert(['duel','sudden','agreement','tease','blind','bottle'].includes(start.match.mode));
    assert.equal(start.match.mode==='bottle',variant==='classic');
  }
});

test('King of the Wrist retains a connected winner for the next spin',async()=>{
  const {send,mutate,host}=await bottleFixture('king');
  const start=await send('start',host);
  const incumbent=start.match.seats[0];
  setBottleWinner(mutate,host,incumbent);
  const next=await send('start',host);
  assert.equal(next.bottle.incumbent,incumbent);
  assert.equal(next.match.seats[0],incumbent);
  assert.equal(new Set(next.match.seats).size,2);
});

test('Grudge Match lets only the previous loser choose a connected opponent',async()=>{
  const {send,mutate,host,players}=await bottleFixture('grudge');
  const start=await send('start',host);
  const [winner,loser]=start.match.seats;
  const chooser=players.find(p=>p.seat===loser);
  const spectator=players.find(p=>!start.match.seats.includes(p.seat));
  setBottleWinner(mutate,host,winner);
  const result=await send('sync',host);
  assert.equal(result.bottle.chooser,loser);
  assert.equal((await send('start',spectator,{opponent:loser})).status,403);
  assert.equal((await send('start',chooser,{opponent:loser})).status,400);
  const next=await send('start',chooser,{opponent:spectator.seat});
  assert.deepEqual(next.match.seats,[loser,spectator.seat]);
});

test('Double Trouble requires four players and scores both winning teammates once',async()=>{
  const {send,mutate,host,players}=await bottleFixture('double');
  assert.equal(host.limits.min,4);
  assert.equal((await send('start',host)).status,409);
  players.push(await send('join',null,{code:host.code}));
  await Promise.all(players.map(p=>send('ready',p)));
  const start=await send('start',host);
  assert.equal(start.match.mode,'relay');
  assert.deepEqual(start.match.relay.map(team=>team.seats.length),[2,2]);
  mutate(host.code,room=>{
    room.match.ended=true;
    room.match.winningTeam=0;
    for(const seat of start.match.relay[0].seats) room.bottle.scores[seat]=4;
  });
  for(let i=0;i<2;i++){
    const result=await send('sync',host);
    assert.deepEqual(result.bottle.champions,start.match.relay[0].seats);
    assert.deepEqual(Object.values(result.bottle.scores),[5,5]);
  }
});

test('Party Championship builds a roster-safe schedule and scores tied rounds once',async()=>{
  const {send,mutate}=fixture();
  const host=await send('create',null,{mode:'party',party:{rounds:3,modes:['race','biscuit','blind']}});
  const players=[host,...await Promise.all([1,2].map(()=>send('join',null,{code:host.code})))];
  const [first,second,third]=players;
  const start=async()=>{
    await Promise.all(players.map(p=>send('ready',p)));
    return send('start',host);
  };
  for(const [index,mode] of ['race','blind','race'].entries()){
    const round=await start();
    assert.equal(round.match.mode,mode);
    assert.equal(round.party.round,index+1);
    assert.deepEqual(round.party.schedule,['race','blind','race']);
    assert.equal((await send('join',null,{code:host.code})).status,409);
    mutate(host.code,room=>{
      room.match.tick=tickCount(ROUND)-1;
      room.match.start=Date.now()-ROUND;
      for(const p of room.players){
        p.game.stage=p.seat===third.seat?1:5;
        p.game.charge=100;
      }
    });
    for(let i=0;i<2;i++){
      const result=await send('sync',host);
      assert.equal(result.party.points[first.seat],3*(index+1));
      assert.equal(result.party.points[second.seat],3*(index+1));
      assert.equal(result.party.points[third.seat],index+1);
      if(index===2) assert.deepEqual(new Set(result.party.champions),new Set([first.seat,second.seat]));
    }
  }
  assert.equal((await start()).party.round,1);
});

test('Party Championship rejects invalid formats and cancels if departures break the schedule',async()=>{
  const {send}=fixture();
  const bad=await send('create',null,{mode:'party',party:{rounds:5,modes:['tournament']}});
  assert.equal(bad.status,400);
  const host=await send('create',null,{mode:'party',party:{rounds:3,modes:['biscuit']}});
  const players=[host,...await Promise.all([1,2,3].map(()=>send('join',null,{code:host.code})))];
  await Promise.all(players.map(p=>send('ready',p)));
  assert.equal((await send('start',host)).match.mode,'biscuit');
  const result=await send('leave',players[3]);
  assert.equal(result.party.cancelled,true);
  assert.equal(result.match.ended,true);
});

test('Mum’s Coming limits inspection to the inspector, warns privately, and rotates roles',async()=>{
  const {send,fill,mutate}=fixture();
  const [host,target,other]=await fill('inspection',3);
  const ready=()=>Promise.all([host,target,other].map(p=>send('ready',p)));
  await ready();
  const start=await send('start',host);
  assert.equal(start.match.inspection.inspector,host.seat);
  assert(start.players.every(p=>p.game===null));
  assert(!start.match.seats.includes(host.seat));
  assert.equal((await send('inspect',target,{target:other.seat})).status,403);
  assert.equal((await send('inspect',host,{target:target.seat})).status,409);
  mutate(host.code,room=>{
    room.match.start=Date.now()-1000;
    room.match.inspection.nextAt=0;
  });
  const inspect=await send('inspect',host,{target:target.seat});
  assert.equal(inspect.status,200);
  assert.equal(inspect.match.inspection.visit,null);
  assert.equal(inspect.match.inspection.busy,true);
  assert.equal((await send('inspect',host,{target:other.seat})).status,409);
  assert.equal((await send('sync',other)).match.inspection.visit,null);
  const warning=(await send('sync',target)).match.inspection;
  assert.equal(warning.visit.seat,target.seat);
  assert.equal(warning.visit.closes-warning.visit.opens,2000);
  assert.equal(warning.targetReady,undefined);
  mutate(host.code,room=>{
    const now=Date.now();
    room.match.start=now-1000;
    room.match.tick=tickCount(1000)-1;
    room.match.inspection.visit.opens=now-300;
    room.match.inspection.visit.closes=now+1500;
    Object.assign(room.players.find(p=>p.seat===target.seat),{direction:1,lease:now+500});
  });
  const caught=await send('sync',target);
  assert.equal(caught.players.find(p=>p.seat===target.seat).game.result,'caught');
  mutate(host.code,room=>{
    const now=Date.now();
    room.match.start=now-ROUND;
    room.match.tick=tickCount(ROUND)-1;
  });
  const result=await send('sync',host);
  assert.equal(result.match.ended,true);
  assert.deepEqual(result.inspectionScores[host.seat],{catches:1,checks:1,completions:0,rounds:0});
  await ready();
  const next=await send('start',host);
  assert.equal(next.match.inspection.inspector,Math.min(target.seat,other.seat));
});

test('Mum’s Coming cancels an unstaffed round without recording role scores',async()=>{
  const {send,fill}=fixture();
  const players=await fill('inspection',3);
  await Promise.all(players.map(p=>send('ready',p)));
  await send('start',players[0]);
  const result=await send('leave',players[0]);
  assert.equal(result.match.ended,true);
  assert.deepEqual(result.inspectionScores,{});
});

test('Party Championship rotates bottle appearances and gives spectators midpoint points',async()=>{
  const {send,mutate}=fixture();
  const host=await send('create',null,{mode:'party',party:{rounds:3,modes:['bottle','bottle-roulette']}});
  const players=[host,...await Promise.all([1,2,3].map(()=>send('join',null,{code:host.code})))];
  const start=async()=>{
    await Promise.all(players.map(p=>send('ready',p)));
    return send('start',host);
  };
  const first=await start();
  assert.equal(first.match.partyBottle,'bottle');
  assert.equal(first.match.seats.length,2);
  const [winner,loser]=first.match.seats;
  const spectators=players.map(p=>p.seat).filter(seat=>!first.match.seats.includes(seat));
  mutate(host.code,room=>{
    room.match.start=Date.now()-ROUND;
    room.match.tick=tickCount(ROUND)-1;
    room.players.find(p=>p.seat===winner).game.stage=5;
  });
  const scored=await send('sync',host);
  assert.equal(scored.party.points[winner],4);
  assert.equal(scored.party.points[loser],3);
  assert(spectators.every(seat=>scored.party.points[seat]===3.5));
  const next=await start();
  assert.equal(next.match.partyBottle,'bottle-roulette');
  assert.deepEqual(new Set(next.match.seats),new Set(spectators));
  mutate(host.code,room=>{
    room.match.ended=true;
    room.match.winner=null;
  });
  const draw=await send('sync',host);
  for(const p of players) assert.equal(draw.party.points[p.seat],scored.party.points[p.seat]+3.5);
});
