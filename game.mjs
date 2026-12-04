// Port of STROKER2's $3134–$31CF and $3213–$322B routines.
// The C64 advances once per five CIA timer interrupts at 60 Hz.
export const STEP = 1000 / 12;
export const ROUND = 90_000;
export const SOLO_ROUND = 31_000;
export const tickCount = (elapsed, stepMs = STEP) => Math.floor(elapsed / stepMs + 1e-9);
export function newPlayer() {
  // The original BASIC initializes $30FA to 1 and $30FD to 4.
  return { stage: 1, position: 1, charge: 100, exertion: 0, warning: false, result: null };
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

export function newMatch(now, seats, mode = 'duel') {
  return { start: now + 3000, tick: 0, winner: null, ended: false, seats, mode, stepMs: STEP };
}

function compare(a, b) {
  if (a.game.result === 'forfeit' || b.game.result === 'forfeit') {
    return Number(a.game.result === 'forfeit') - Number(b.game.result === 'forfeit');
  }
  return (a.game.finishedAt ?? Infinity) === (b.game.finishedAt ?? Infinity)
    ? b.game.stage - a.game.stage
    : (a.game.finishedAt ?? Infinity) - (b.game.finishedAt ?? Infinity);
}

export function finish(match, players, reason) {
  const sorted = [...players].sort(compare);
  match.placements = sorted.map((player, i) => ({
    seat: player.seat,
    rank: i && compare(player, sorted[i - 1]) === 0
      ? sorted.findIndex(other => compare(player, other) === 0) + 1 : i + 1,
    stage: player.game.stage,
    finishMs: player.game.finishedAt == null ? null : Math.round(player.game.finishedAt * (match.stepMs ?? 100))
  }));
  match.winner = sorted.length && (sorted.length === 1 || compare(sorted[0], sorted[1]) < 0) ? sorted[0].seat : null;
  const last = match.placements.at(-1)?.rank;
  match.biscuit = match.mode === 'biscuit' ? match.placements.filter(p => p.rank === last).map(p => p.seat) : [];
  for (const player of players) player.game.result ??= reason;
  match.ended = true;
}

export function advance(room, now) {
  const match = room.match;
  if (!match || match.ended || now < match.start) return;
  const players = match.seats ? room.players.filter(player => match.seats.includes(player.seat)) : room.players;
  // Existing rooms retain the cadence they started with across server updates.
  const stepMs = match.stepMs ?? 100;
  const limit = tickCount(ROUND, stepMs);
  const count = Math.min(limit, tickCount(now - match.start, stepMs));
  while (match.tick < count) {
    match.tick++;
    const time = match.start + match.tick * stepMs;
    for (const player of players) {
      const wasPlaying = !player.game.result;
      step(player.game, time <= player.lease ? player.direction : 0);
      if (wasPlaying && player.game.result === 'complete') player.game.finishedAt = match.tick;
    }
    const complete = players.some(player => player.game.result === 'complete');
    const finalTick = match.tick === limit;
    if (finalTick || (match.mode !== 'biscuit' && (complete || players.every(player => player.game.result)))) {
      finish(match, players, complete ? 'opponent-finished' : 'timeout');
      break;
    }
  }
}
