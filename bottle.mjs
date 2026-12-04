// Pick from players with the fewest appearances, using randomness to break ties.
export const BOTTLE_TARGET = 5;

export function spinBottle(series, seats) {
  const pool=[...seats];
  const selected=[];
  for(let i=0;i<2;i++){
    const fewest=Math.min(...pool.map(seat=>series.appearances[seat]??0));
    const candidates=pool.filter(seat=>(series.appearances[seat]??0)===fewest);
    const roll=crypto.getRandomValues(new Uint32Array(1))[0]/2**32;
    const seat=candidates[Math.floor(roll*candidates.length)];
    selected.push(seat);
    pool.splice(pool.indexOf(seat),1);
    series.appearances[seat]=(series.appearances[seat]??0)+1;
  }
  series.round++;
  return selected;
}

export function settleBottle(series, match) {
  if (!series || !match?.ended || match.recorded) return;
  match.recorded=true;
  if (match.winner===null) return;
  const winner=match.winner;
  series.scores[winner]=(series.scores[winner]??0)+1;
  if(series.scores[winner]===BOTTLE_TARGET) series.champion=winner;
}
