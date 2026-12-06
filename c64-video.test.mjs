import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {HEIGHT,WIDTH,SCENE_BYTES,clockMarks,rgba,videoFrame} from './public/c64-video.mjs';
const asset=new Uint8Array(await readFile('public/c64-scene.bin'));
test('online version draws the unscaled C64 screen and renders the VIC sprite bytes',()=>{
  assert.equal(asset.length,SCENE_BYTES);
  const normal=videoFrame(asset);
  const moved=videoFrame(asset,{position:4});
  assert.equal(normal.length,320*200);
  assert.equal(rgba(normal).length,320*200*4);
  assert.notDeepEqual(normal,moved);
  assert.equal(normal[20*320+14],moved[20*320+14]);
  assert(normal.some(pixel=>pixel===9));
});
test('C64 screen copies grow the cylinder and update the warning and clock art',()=>{
  const init=videoFrame(asset);
  const grown=videoFrame(asset,{stage:4});
  const warn=videoFrame(asset,{stage:4,warning:true,seconds:0});
  assert.notDeepEqual(init,grown);
  assert.notDeepEqual(grown,warn);
  assert(warn.some(pixel=>pixel===2));
});


// Reference composited from the original PRG's screen RAM, color RAM and
// VIC registers at $3230 (round start) and $3240 (idle timeout).
test('start and idle timeout match the original C64 pixels',()=>{
  const hash=frame=>createHash('sha256').update(frame).digest('hex');
  assert.equal(hash(videoFrame(asset)), 'cc6e8e9eab6bc9df51c1de0c79a74d1d4b853a24ee518de0399941025952823f');
  assert.equal(hash(videoFrame(asset,{stage:0,expired:12})), '3a186ee0968874f927c9cfabcffbe7b5ebc24e224555ab6b29769c64bdf73e88');
  assert.equal(clockMarks(2559,31000),0);
  assert.equal(clockMarks(2560,31000),1);
  assert.equal(clockMarks(30972,31000),12);
});

test('custom cylinder colours tint the shaft and base while preserving other palette colours',()=>{
  const tan=0xbe835f;
  for(const state of [{stage:0,position:4},{stage:1,position:1},{stage:8,position:2},{stage:4,warning:true}]){
    const frame=videoFrame(asset,state);
    const original=rgba(frame);
    const custom=rgba(frame,tan);
    let shaft=0, base=0;
    for(let i=0;i<frame.length;i++){
      const offset=i*4;
      const altered=original[offset]!==custom[offset]||original[offset+1]!==custom[offset+1]||original[offset+2]!==custom[offset+2];
      assert.equal(altered,frame[i]===10);
      if(!altered) continue;
      if(i<160*WIDTH) shaft++;
      if(i>=172*WIDTH) base++;
      assert.equal(custom[offset],tan>>16);
    }
    if(!state.warning) {
      assert(shaft>100);
      assert(base>100);
    }
  }
});
