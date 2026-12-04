// Fixed bracket seeds keep the byes distributed between both halves.
export function createBracket(seats) {
  const seeds = seats.length <= 4 ? [1,4,2,3] : [1,8,4,5,2,7,3,6];
  const rounds = [];
  for (let size = seeds.length / 2; size >= 1; size /= 2) {
    rounds.push(Array.from({length:size}, () => ({seats:[null,null], state:'waiting', winner:null, replays:0})));
  }
  rounds[0].forEach((pair,index) => {
    pair.seats = seeds.slice(index*2,index*2+2).map(seed=>seats[seed-1] ?? null);
  });
  return {rounds, current:null, champion:null, ended:false};
}

export function completePair(bracket, round, index, winner) {
  const pair = bracket.rounds[round][index];
  pair.winner = winner;
  pair.state = 'complete';
  bracket.current = null;
  if (round === bracket.rounds.length - 1) {
    bracket.champion = winner;
    bracket.ended = true;
  } else {
    bracket.rounds[round+1][Math.floor(index/2)].seats[index%2] = winner;
  }
}

export function nextPair(bracket, available) {
  for (const [round,pairs] of bracket.rounds.entries()) {
    for (const [index,pair] of pairs.entries()) {
      if (pair.state === 'complete') continue;
      const seats = pair.seats.filter(seat=>seat !== null && available.has(seat));
      if (seats.length === 2) {
        bracket.current = {round,index};
        return seats;
      }
      completePair(bracket,round,index,seats[0] ?? null);
    }
  }
  return [];
}
