import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {advance,newMatch,newPlayer,ROUND,STEP,tickCount} from './game.mjs';
import {videoFrame,WIDTH} from './public/c64-video.mjs';

function round(mode) {
  const players=[1,2,3].map(seat=>({seat,game:newPlayer(),direction:0,lease:Infinity}));
  players[0].expert=true;
  const match=newMatch(0,[1,2,3],mode,players);
  return {players,match};
}

function tick(room, at) {
  const count=tickCount(at);
  room.match.tick=count-1;
  advance(room,room.match.start+count*STEP);
}

test('Marathon tightens fatigue and ranks the last survivor first',()=>{
  const room=round('marathon');
  assert.equal(room.match.duration,120000);
  room.players[0].direction=1;
  room.players[0].game.exertion=18;
  tick(room,60_000);
  assert.equal(room.players[0].game.result,'too-fast');
  assert.equal(room.match.ended,false);
  room.match.arcade.players[2].idle=tickCount(5000)-1;
  room.players[2].direction=1;
  room.players[1].direction=0;
  tick(room,60_100);
  assert.equal(room.players[1].game.result,'inactive');
  assert.equal(room.match.winner,3);
});

test('Sudden Death eliminates a player who pushes at the end of travel',()=>{
  const room=round('sudden');
  room.players[0].game.position=4;
  room.players[0].direction=1;
  tick(room,100);
  assert.equal(room.players[0].game.result,'timing-mistake');
  assert.equal(room.match.ended,false);
});

test("Gentleman’s Agreement waits for the other finishers and picks the closest time",()=>{
  const room=round('agreement');
  for(const [i,elapsed] of [45_000,61_000,65_000].entries()){
    const player=room.players[i];
    Object.assign(player.game,{stage:7,charge:209});
    player.direction=1;
    tick(room,elapsed);
    assert.equal(room.match.ended,i===2);
  }
  assert.equal(room.match.winner,2);
  assert.deepEqual(room.match.placements.map(p=>p.seat),[2,3,1]);
});

test('expert Handicap settings tighten only the selected player’s fatigue limit',()=>{
  const room=round('handicap');
  for(const player of room.players){
    player.game.exertion=17;
    player.direction=1;
  }
  tick(room,100);
  assert.equal(room.players[0].game.result,'too-fast');
  assert.equal(room.players[1].game.result,null);
  assert.equal(room.match.ended,false);
});

test('The Tease counts a streak at 7/8 and disqualifies a finisher',()=>{
  const room=round('tease');
  room.players[0].game.stage=7;
  advance(room,room.match.start+500);
  assert.equal(room.match.arcade.players[1].bestSeven,6);
  const finisher=room.players[1];
  Object.assign(finisher.game,{stage:7,charge:209});
  finisher.direction=1;
  tick(room,600);
  assert.equal(finisher.game.result,'finished-too-soon');
  assert.equal(room.match.ended,false);
  tick(room,ROUND);
  assert.equal(room.match.winner,1);
  assert(room.match.placements[0].metricMs>=500);
});

test('Roulette applies the same changing timing rule to all players',()=>{
  const room=round('roulette');
  const pockets=room.match.arcade.pockets;
  assert.equal(new Set(pockets.map(p=>p.name)).size,3);
  tick(room,15000);
  assert.equal(room.match.arcade.phase,pockets[1].name);
  for(const player of room.players) assert.equal(player.game.charge,100-pockets[1].decay);
  tick(room,30000);
  assert.equal(room.match.arcade.phase,pockets[2].name);
});

test('hidden clock and progress clear the corresponding PETSCII regions',async()=>{
  const asset=new Uint8Array(await readFile('public/c64-scene.bin'));
  const visible=videoFrame(asset);
  const frame=videoFrame(asset,{hideClock:true,hideProgress:true});
  assert(visible.slice(16*WIDTH+216,80*WIDTH).some(Boolean));
  for(let y=16;y<72;y++) assert(frame.slice(y*WIDTH+216,y*WIDTH+320).every(pixel=>pixel===0));
  for(let y=80;y<192;y++) assert(frame.slice(y*WIDTH+280,y*WIDTH+320).every(pixel=>pixel===0));
  assert.deepEqual(frame.slice(0,8*WIDTH),visible.slice(0,8*WIDTH));
});

test('Synchronised Strokers counts attempted movement and requires 75% accuracy at 8/8',()=>{
  const room=round('rhythm');
  const {rhythm}=room.match;
  rhythm.game.stage=7;
  rhythm.game.charge=205;
  room.players[0].direction=1;
  tick(room,100);
  assert.equal(rhythm.attempts,1);
  assert.equal(rhythm.hits,0);
  for(const player of room.players) player.direction=1;
  rhythm.game.charge=205;
  tick(room,200);
  assert.equal(rhythm.game.result,null);
  assert.equal(rhythm.game.stage,7);
  for(const player of room.players) player.direction=-1;
  tick(room,300);
  for(const player of room.players) player.direction=1;
  rhythm.game.charge=205;
  tick(room,400);
  assert.equal(rhythm.hits,3);
  assert.equal(rhythm.attempts,4);
  assert.equal(rhythm.game.result,'complete');
  assert.equal(room.match.ended,true);
});
