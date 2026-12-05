export const BOTTLE_TARGET = 5;
export const BOTTLE_VARIANTS = {
  balanced:{name:'Balanced Bottle',min:3},
  classic:{name:'Classic Bottle',min:3},
  king:{name:'King of the Wrist',min:3},
  double:{name:'Double Trouble',min:4},
  roulette:{name:'Bottle Roulette',min:3},
  grudge:{name:'Grudge Match',min:3}
};

const rouletteModes=['duel','sudden','agreement','tease','blind'];

function randomItem(items) {
  const range=2**32;
  const cutoff=range-range%items.length;
  const roll=new Uint32Array(1);
  do crypto.getRandomValues(roll); while (roll[0]>=cutoff);
  return items[roll[0]%items.length];
}

export function spinBottle(series, seats, opponent) {
  const variant=series.variant??'balanced';
  const pool=[...seats];
  const selected=[];
  const fixed=variant==='king'?series.incumbent:variant==='grudge'?series.chooser:null;
  if (pool.includes(fixed)) {
    selected.push(fixed);
    pool.splice(pool.indexOf(fixed),1);
    if (variant==='grudge'&&pool.includes(opponent)) {
      selected.push(opponent);
      pool.splice(pool.indexOf(opponent),1);
    }
  }
  while (selected.length<(variant==='double'?4:2)) {
    const fewest=Math.min(...pool.map(seat=>series.appearances[seat]??0));
    const candidates=['balanced','double'].includes(variant)
      ? pool.filter(seat=>(series.appearances[seat]??0)===fewest)
      : pool;
    const seat=randomItem(candidates);
    selected.push(seat);
    pool.splice(pool.indexOf(seat),1);
  }
  for (const seat of selected) series.appearances[seat]=(series.appearances[seat]??0)+1;
  series.round++;
  return selected;
}

export function bottleRoundMode(variant) {
  if (variant==='double') return 'relay';
  if (variant==='roulette') return randomItem(rouletteModes);
  return 'bottle';
}

export function settleBottle(series, match, available) {
  if (!series || !match?.ended || match.recorded) return;
  match.recorded=true;
  const winners=match.relay ? match.relay[match.winningTeam]?.seats??[]
    : match.winner==null?[]:[match.winner];
  const scoring=winners.filter(seat=>available?.includes(seat)??true);
  if (series.variant==='king'&&scoring.length) series.incumbent=scoring[0];
  if (series.variant==='grudge') series.chooser=scoring.length
    ? match.seats.find(seat=>!winners.includes(seat)&&(available?.includes(seat)??true))??null : null;
  for (const seat of scoring) series.scores[seat]=(series.scores[seat]??0)+1;
  const champions=scoring.filter(seat=>series.scores[seat]>=series.target);
  if (champions.length) {
    series.champions=champions;
    series.champion=champions[0];
  }
}
