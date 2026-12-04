import test from 'node:test';
import assert from 'node:assert/strict';
import {newPlayer,step} from './game.mjs';
import {practiceCue} from './public/practice.mjs';

test('guided practice coaches a real growth step and warns when to release',()=>{
  const player=newPlayer();
  const start=practiceCue(player,0,0);
  assert.equal(start.key,1);
  let previousDirection=0;
  while(player.stage<2){
    const cue=practiceCue(player,0,previousDirection);
    previousDirection=cue.key;
    step(player,cue.key);
  }
  assert.equal(player.stage,2);
  assert.equal(player.charge,150);
  while(!player.warning){
    const cue=practiceCue(player,0,previousDirection);
    previousDirection=cue.key;
    step(player,cue.key);
  }
  assert.equal(practiceCue(player,1,previousDirection).key,0);
  step(player,0);
  assert.equal(player.warning,false);
  assert.notEqual(practiceCue(player,0,previousDirection).key,0);
});
