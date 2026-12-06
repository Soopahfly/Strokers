import {ARCADE_MODES, createArcade, arcadeRanking, arcadeMetric, playArcadeTick} from './arcade-modes.mjs';
// Port of STROKER2's $3134–$31CF and $3213–$322B routines.
// The C64 advances once per five CIA timer interrupts at 60 Hz.
export const STEP = 1000 / 12;
export const ROUND = 90_000;
export const SOLO_ROUND = 31_000;
export const tickCount = (elapsed, stepMs = STEP) => Math.floor(elapsed / stepMs + 1e-9);
export function isLastSecondWin(game, duration, soloTick, room) {
  if(game.result!=='complete'||game.stage!==8) return false;
  if(!room) return duration-Math.round(soloTick*STEP)<=2000;

  const {match,seat}=room;
  if(!match?.ended||!match.seats?.includes(seat)||match.mode==='elimination') return false;
  if(match.relay) {
    if(!match.relay[match.winningTeam]?.seats.includes(seat)) return false;
  } else if(!match.circle&&!match.rhythm&&match.winner!==seat) {
    return false;
  }
  const finishTick=game.finishedAt??match.tick;
  return duration-Math.round(finishTick*(match.stepMs??100))<=2000;
}

export function newPlayer() {
  // The original BASIC initializes $30FA to 1 and $30FD to 4.
  return { stage: 1, position: 1, charge: 100, exertion: 0, warning: false, result: null };
}

export function step(p, direction, fatigueLimit=21, decay=9) {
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
    p.charge -= decay;
    if (p.charge < 0) {
      p.charge = 20;
      p.stage = Math.max(0, p.stage - 1);
    }
  }
  const warningAt = Math.min(16,fatigueLimit-3);
  p.warning = p.exertion>=warningAt;
  if (p.stage === 8) p.result = 'complete';
  else if (p.exertion >= fatigueLimit) p.result = 'too-fast';
}

export function newMatch(now, seats, mode = 'duel', players = []) {
  const match = { start: now + 3000, tick: 0, winner: null, ended: false, seats, mode, stepMs: STEP };
  if (ARCADE_MODES[mode]) {
    match.arcade=createArcade(mode,players);
    match.duration=ARCADE_MODES[mode].duration??ROUND;
  }
  if (mode==='circle') match.circle={game:newPlayer(),turn:seats[0],untilTick:0};
  if (mode==='relay') {
    const midpoint=seats.length/2;
    match.relay=[seats.slice(0,midpoint),seats.slice(midpoint)].map(group=>({
      seats:group,game:newPlayer(),turn:group[0],untilTick:0,nextStage:3
    }));
  }
  if (mode==='elimination') match.moves=Object.fromEntries(seats.map(seat=>[seat,0]));
  if (mode==='rhythm') match.rhythm={game:newPlayer(),attempts:0,hits:0};
  return match;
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
  const rankArcade=arcadeRanking(match);
  const rank=(a,b)=> !rankArcade||a.game.result==='forfeit'||b.game.result==='forfeit' ? compare(a,b) : rankArcade(a,b);
  const sorted = [...players].sort(rank);
  match.placements = sorted.map((player, i) => ({
    seat: player.seat,
    rank: i && rank(player, sorted[i - 1]) === 0
      ? sorted.findIndex(other => rank(player, other) === 0) + 1 : i + 1,
    stage: player.game.stage,
    metricMs: arcadeMetric(match,player),
    finishMs: player.game.finishedAt == null ? null : Math.round(player.game.finishedAt * (match.stepMs ?? 100))
  }));
  match.winner = sorted.length && (sorted.length === 1 || rank(sorted[0], sorted[1]) < 0) ? sorted[0].seat : null;
  const last = match.placements.at(-1)?.rank;
  match.biscuit = match.mode === 'biscuit' ? match.placements.filter(p => p.rank === last).map(p => p.seat) : [];
  for (const player of players) player.game.result ??= reason;
  match.ended = true;
}

export function passCircleTurn(match, players) {
  const {circle,seats}=match;
  const available=players.filter(player=>!player.left && seats.includes(player.seat));
  if (available.length<2) {
    circle.game.result='not-enough-players';
    match.ended=true;
    return;
  }
  const from=seats.indexOf(circle.turn);
  for(let offset=1;offset<seats.length;offset++){
    const next=available.find(p=>p.seat===seats[(from+offset)%seats.length]);
    if (!next) continue;
    circle.turn=next.seat;
    circle.untilTick=match.tick+tickCount(1250,match.stepMs);
    next.direction=0;
    next.lease=0;
    return;
  }
}

function advanceCircle(match, players, time, finalTick) {
  const {circle}=match;
  if (match.tick>circle.untilTick) {
    const player=players.find(p=>p.seat===circle.turn&&!p.left);
    const before=circle.game.stage;
    step(circle.game, player&&time<=player.lease ? player.direction : 0);
    if (circle.game.stage>before&&!circle.game.result&&!finalTick) passCircleTurn(match,players);
  }
  if (finalTick) circle.game.result ??= 'timeout';
  match.ended=!!circle.game.result;
}

function passRelayTurn(match,team,players) {
  const current=team.seats.indexOf(team.turn);
  const ordered=[...team.seats.slice(current+1),...team.seats.slice(0,current+1)];
  const next=ordered.map(seat=>players.find(p=>p.seat===seat&&!p.left)).find(Boolean);
  if (!next) {
    team.game.result='forfeit';
    return;
  }
  team.turn=next.seat;
  team.untilTick=match.tick+tickCount(1250,match.stepMs);
  next.lease=0;
}

function settleRelay(match, finalTick=false) {
  const [a,b]=match.relay.map(team=>team.game);
  const complete=Number(a.result==='complete')-Number(b.result==='complete');
  const forfeits=Number(b.result==='forfeit')-Number(a.result==='forfeit');
  if (!finalTick&&!complete&&!forfeits&&!(a.result&&b.result)) return;
  const lead=complete||forfeits||a.stage-b.stage;
  match.winningTeam=lead===0?null:lead>0?0:1;
  for (const team of match.relay) team.game.result??=finalTick?'timeout':'opponent-finished';
  match.ended=true;
}

export function leaveRelay(match,players,seat) {
  const team=match.relay.find(team=>team.seats.includes(seat));
  if (team?.turn===seat&&!team.game.result) passRelayTurn(match,team,players);
  settleRelay(match);
}

function advanceRelay(match, players, time, finalTick) {
  for (const team of match.relay) {
    if (team.game.result||match.tick<=team.untilTick) continue;
    const player=players.find(p=>p.seat===team.turn&&!p.left);
    step(team.game,player&&time<=player.lease?player.direction:0);
    if (!team.game.result&&team.game.stage>=team.nextStage) {
      team.nextStage+=2;
      passRelayTurn(match,team,players);
    }
  }
  settleRelay(match,finalTick);
}

export function inspectDoor(match, seat, now) {
  const door=match.inspection;
  if (!door||match.ended||now<match.start||door.visit||now<door.nextAt||now<(door.targetReady[seat]??0)) return false;
  const opens=now+750;
  door.visit={seat,opens,closes:opens+2000};
  door.nextAt=now+8000;
  door.targetReady[seat]=now+20000;
  door.checks++;
  return true;
}

function advanceInspection(match, players, time, finalTick) {
  const door=match.inspection;
  const visit=door.visit;
  const open=visit&&time>=visit.opens+167&&time<visit.closes;
  for(const player of players) {
    const direction=time<=player.lease?player.direction:0;
    if (open&&visit.seat===player.seat&&direction&&!player.game.result) {
      player.game.result='caught';
      door.catches++;
      continue;
    }
    const wasPlaying=!player.game.result;
    step(player.game,direction);
    if (wasPlaying&&player.game.result==='complete') player.game.finishedAt=match.tick;
  }
  if (visit&&time>=visit.closes) door.visit=null;
  if (finalTick||players.every(player=>player.game.result)) finish(match,players,'timeout');
}

function advanceRhythm(match, players, time, finalTick) {
  const {rhythm}=match;
  const {game}=rhythm;
  const input=players.filter(player=>!player.left)
    .map(player=>time<=player.lease?player.direction:0);
  const direction=input[0];
  const next=game.position+direction;
  const inSync=direction&&input.every(value=>value===direction)&&next>=0&&next<=4;
  if (input.some(Boolean)) rhythm.attempts++;
  if (inSync) rhythm.hits++;
  step(game,inSync?direction:0);
  if (game.result==='complete'&&rhythm.hits*4<rhythm.attempts*3) {
    game.stage=7;
    game.result=game.exertion>=21?'too-fast':null;
  }
  if (finalTick) game.result ??= 'timeout';
  match.ended=!!game.result;
}

export function advance(room, now) {
  const match = room.match;
  if (!match || match.ended || now < match.start) return;
  const players = match.seats ? room.players.filter(player => match.seats.includes(player.seat)) : room.players;
  // Existing rooms retain the cadence they started with across server updates.
  const stepMs = match.stepMs ?? 100;
  const limit = tickCount(match.duration??ROUND, stepMs);
  const count = Math.min(limit, tickCount(now - match.start, stepMs));
  while (match.tick < count) {
    match.tick++;
    const time = match.start + match.tick * stepMs;
    const finalTick = match.tick === limit;
    if (match.arcade) {
      playArcadeTick(match,players,time,finalTick,step,finish);
      if (match.ended) break;
      continue;
    }
    if (match.inspection) {
      advanceInspection(match,players,time,finalTick);
      if (match.ended) break;
      continue;
    }
    if (match.relay) {
      advanceRelay(match,players,time,finalTick);
      if (match.ended) break;
      continue;
    }
    if (match.rhythm) {
      advanceRhythm(match,players,time,finalTick);
      if (match.ended) break;
      continue;
    }
    if (match.circle) {
      advanceCircle(match,players,time,finalTick);
      if (match.ended) break;
      continue;
    }
    for (const player of players) {
      const wasPlaying = !player.game.result;
      const before=player.game.position;
      step(player.game, time <= player.lease ? player.direction : 0);
      if (match.moves&&player.game.position!==before) match.moves[player.seat]++;
      if (wasPlaying && player.game.result === 'complete') player.game.finishedAt = match.tick;
    }
    const complete = players.some(player => player.game.result === 'complete');
    if (finalTick || (match.mode !== 'biscuit' && (complete || players.every(player => player.game.result)))) {
      finish(match, players, complete ? 'opponent-finished' : 'timeout');
      break;
    }
  }
}
