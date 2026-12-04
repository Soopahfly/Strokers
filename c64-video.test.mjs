import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {HEIGHT,WIDTH,rgba,videoFrame} from './public/c64-video.mjs';
const asset=new Uint8Array(await readFile('public/c64-scene.bin'));
test('online version draws the unscaled C64 screen and renders the VIC sprite bytes',()=>{
  assert.equal(asset.length,WIDTH*HEIGHT+189);
  const normal=videoFrame(asset);
  const moved=videoFrame(asset,{position:4});
  assert.equal(normal.length,320*200);
  assert.equal(rgba(normal).length,320*200*4);
  assert.notDeepEqual(normal,moved);
  assert.equal(normal[20*320+14],asset[20*320+14]);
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
