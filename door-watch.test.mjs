import test from 'node:test';
import assert from 'node:assert/strict';
import {newPlayer,tickCount} from './game.mjs';
import {doorCue,newDoorWatch,stepDoorWatch} from './public/door-watch.mjs';

function approaching(turnBack=100) {
  return {phase:'approaching',distance:turnBack-1,speed:2,turnBack};
}

const fixed=()=>0.5;

test('movement on the opening tick ends the attempt before it can score',()=>{
  const watch=approaching();
  const player={...newPlayer(),stage:7,charge:209};
  stepDoorWatch(watch,player,1,fixed);
  assert.equal(player.result,'caught');
  assert.equal(player.stage,7);
  assert.match(doorCue(watch),/Door open/);
});

test('waiting out the open door drains charge and allows movement after it closes',()=>{
  const watch=approaching();
  const player=newPlayer();
  stepDoorWatch(watch,player,0,fixed);
  assert.equal(watch.phase,'open');
  assert.equal(watch.remaining,tickCount(2000));
  for(let i=0;i<tickCount(2000);i++) stepDoorWatch(watch,player,0,fixed);
  assert.equal(player.result,null);
  assert.equal(watch.phase,'quiet');
  assert(player.stage<1);
  stepDoorWatch(watch,player,1,fixed);
  assert.equal(player.position,2);
});

test('a false alarm retreats without catching the player',()=>{
  const watch=approaching(75);
  const player=newPlayer();
  stepDoorWatch(watch,player,1,fixed);
  assert.equal(watch.phase,'retreating');
  assert.match(doorCue(watch),/False alarm/);
  assert.equal(player.position,2);
  for(let i=0;i<20;i++) stepDoorWatch(watch,player,0,fixed);
  assert.equal(watch.phase,'quiet');
  assert.equal(player.result,null);
});

test('a fresh round starts with the door closed and later begins an approach',()=>{
  const watch=newDoorWatch(fixed);
  const player=newPlayer();
  for(let i=0;i<tickCount(6000)-1;i++) stepDoorWatch(watch,player,0,fixed);
  assert.equal(watch.phase,'quiet');
  stepDoorWatch(watch,player,0,fixed);
  assert.equal(watch.phase,'approaching');
});
