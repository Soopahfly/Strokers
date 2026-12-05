import {step,tickCount} from '../game.mjs';

export const DOOR_ROUND = 60_000;
const OPEN_TICKS=tickCount(2000);

function approach(watch, random) {
  watch.phase='approaching';
  watch.distance=0;
  watch.speed=1.5+random()*1.5;
  watch.turnBack=random()<0.25?65+random()*25:100;
}

export function newDoorWatch(random=Math.random) {
  return {phase:'quiet',distance:0,remaining:tickCount(4000+random()*4000)};
}

export function stepDoorWatch(watch, player, direction, random=Math.random) {
  if (player.result) return;
  if (watch.phase==='open') {
    if (direction) {
      player.result='caught';
      return;
    }
    step(player,0);
    if (--watch.remaining===0) {
      watch.phase='quiet';
      watch.distance=0;
      watch.remaining=tickCount(4000+random()*4000);
    }
    return;
  }

  if (watch.phase==='quiet'&&--watch.remaining===0) approach(watch,random);
  if (watch.phase==='retreating') {
    watch.distance=Math.max(0,watch.distance-4);
    if (watch.distance===0) {
      watch.phase='quiet';
      watch.remaining=tickCount(2000+random()*2000);
    }
  }
  if (watch.phase==='approaching') {
    watch.distance=Math.min(100,watch.distance+watch.speed*(0.7+random()*0.6));
    if (watch.distance>=watch.turnBack) {
      if (watch.turnBack<100) watch.phase='retreating';
      else {
        watch.phase='open';
        watch.remaining=OPEN_TICKS;
        if (direction) {
          player.result='caught';
          return;
        }
      }
    }
  }
  step(player,direction);
}

export function doorCue(watch) {
  if (watch.phase==='open') return 'Door open. Wait until it closes.';
  if (watch.phase==='retreating') return 'False alarm. Footsteps are fading.';
  if (watch.distance>=72) return 'At the door. Release both controls!';
  if (watch.phase==='approaching') return 'Footsteps approaching.';
  return 'Door closed. Keep going.';
}
