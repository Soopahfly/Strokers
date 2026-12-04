// Coaching describes the active input without changing the C64 simulation.
export function practiceCue(player, direction, lastDirection) {
  if (player.warning) return {key:0,text:'Release both keys until Steady returns.'};
  if (player.position===4) return {key:-1,text:'Reverse now. Hold Q to move up.'};
  if (player.position===0) return {key:1,text:'Reverse now. Hold A to move down.'};
  const key=direction||lastDirection||1;
  return key<0 ? {key,text:'Hold Q until the hand reaches the top.'}
    : {key,text:'Hold A until the hand reaches the bottom.'};
}
