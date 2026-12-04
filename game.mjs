// Port of STROKER2's $3134–$31CF and $3213–$322B routines.
export const STEP = 100;
export const ROUND = 90_000;
export function newPlayer() {
  return { stage: 0, position: 0, charge: 100, exertion: 0, warning: false, result: null };
}

export function step(p, direction) {
  if (p.result) return;
  const next = p.position + direction;
  if (direction && next >= 0 && next <= 4) {
    p.position = next;
    p.exertion++;
    p.charge += direction === -1 ? 11 : 10;
    if (p.charge >= 210 && p.stage < 8) {
      p.charge = 150;
      p.stage++;
    }
  } else {
    p.exertion = Math.max(0, p.exertion - 1);
    p.charge -= 9;
    if (p.charge < 0) {
      p.charge = 20;
      p.stage = Math.max(0, p.stage - 1);
    }
  }
  if (p.exertion === 15) p.warning = false;
  if (p.exertion === 16) p.warning = true;
  if (p.stage === 8) p.result = 'complete';
  else if (p.exertion === 21) p.result = 'too-fast';
}

export function newMatch(now) {
  return { start: now + 3000, tick: 0, winner: null, ended: false };
}

export function advance(room, now) {
  const match = room.match;
  if (!match || match.ended || now < match.start) return;
  const count = Math.min(ROUND / STEP, Math.floor((now - match.start) / STEP));
  while (match.tick < count) {
    match.tick++;
    const time = match.start + match.tick * STEP;
    for (const player of room.players) {
      step(player.game, time <= player.lease ? player.direction : 0);
    }
    const completed = room.players.filter(player => player.game.result === 'complete');
    if (completed.length || match.tick === ROUND / STEP || room.players.every(player => player.game.result)) {
      for (const player of room.players) player.game.result ??= completed.length ? 'opponent-finished' : 'timeout';
      const [a,b] = room.players;
      match.winner = completed.length === 1 ? completed[0].seat :
        completed.length === 2 || a.game.stage === b.game.stage ? null :
        a.game.stage > b.game.stage ? a.seat : b.seat;
      match.ended = true;
      break;
    }
  }
}
