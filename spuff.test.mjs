import test from 'node:test';
import assert from 'node:assert/strict';
import {isLastSecondWin,ROUND,SOLO_ROUND,STEP,tickCount} from './game.mjs';

const complete={stage:8,result:'complete'};

test('Spuff triggers at the two-second boundary for timed solo wins',()=>{
  const boundary=tickCount(SOLO_ROUND-2000);
  assert.equal(isLastSecondWin(complete,SOLO_ROUND,boundary-1),false);
  assert.equal(isLastSecondWin(complete,SOLO_ROUND,boundary),true);
  assert.equal(isLastSecondWin(complete,SOLO_ROUND,tickCount(SOLO_ROUND)),true);
  assert.equal(isLastSecondWin({stage:7,result:'timeout'},SOLO_ROUND,tickCount(SOLO_ROUND)),false);
});

test('Spuff checks the actual finish tick and skips spectators, draws and eliminated finishers',()=>{
  const late=tickCount(ROUND-1000);
  const early=tickCount(ROUND-4000);
  const match={ended:true,mode:'biscuit',seats:[1,2,3,4],winner:1,tick:tickCount(ROUND),stepMs:STEP};
  assert.equal(isLastSecondWin({...complete,finishedAt:early},ROUND,0,{match,seat:1}),false);
  assert.equal(isLastSecondWin({...complete,finishedAt:late},ROUND,0,{match,seat:1}),true);
  assert.equal(isLastSecondWin({...complete,finishedAt:late},ROUND,0,{match,seat:5}),false);
  assert.equal(isLastSecondWin({...complete,finishedAt:late},ROUND,0,{match:{...match,winner:null},seat:1}),false);
  assert.equal(isLastSecondWin({...complete,finishedAt:late},ROUND,0,{match:{...match,mode:'elimination'},seat:1}),false);
});

test('Spuff supports winning shared cylinders and Relay teammates',()=>{
  const tick=tickCount(ROUND-1000);
  const match={ended:true,seats:[1,2,3,4],tick,stepMs:STEP};
  assert.equal(isLastSecondWin(complete,ROUND,0,{match:{...match,circle:{}},seat:2}),true);
  const relay={...match,relay:[{seats:[1,2]},{seats:[3,4]}],winningTeam:0};
  assert.equal(isLastSecondWin(complete,ROUND,0,{match:relay,seat:2}),true);
  assert.equal(isLastSecondWin(complete,ROUND,0,{match:relay,seat:3}),false);
});
