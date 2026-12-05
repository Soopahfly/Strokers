import { ARCADE_MODES } from './arcade-modes.mjs';
import { advance, finish, newMatch, newPlayer, passCircleTurn, leaveRelay, inspectDoor } from './game.mjs';
import { createBracket, completePair, nextPair } from './tournament.mjs';
import { BOTTLE_TARGET, BOTTLE_VARIANTS, bottleRoundMode, spinBottle, settleBottle } from './bottle.mjs';

export const ROOM_MODES = {
  duel: { min:2, max:2 },
  race: { min:3, max:8 },
  biscuit: { min:4, max:8 },
  tournament: { min:4, max:8 },
  bottle: { min:3, max:8 },
  circle: { min:3, max:8 },
  rhythm: { min:2, max:8 },
  relay: { min:4, max:8 },
  elimination: { min:3, max:8 },
  party: { min:3, max:8 },
  inspection: { min:3, max:8 },
  ...ARCADE_MODES
};

const PARTY_BOTTLE_MODES={bottle:'balanced','bottle-roulette':'roulette'};
const PARTY_MODES=['race','biscuit','marathon','sudden','agreement','tease','blind','roulette',...Object.keys(PARTY_BOTTLE_MODES)];
const partyMinimum=mode=>PARTY_BOTTLE_MODES[mode]?ROOM_MODES.bottle.min:ROOM_MODES[mode].min;
const PARTY_LENGTHS=[3,5,7,10];

const MAX_IDLE = 2 * 60 * 60 * 1000;
const ATTEMPT_WINDOW = 60_000;
const MAX_ATTEMPTS = 10;
const PBKDF2_ITERATIONS = 100_000;
const encoder = new TextEncoder();

function validAccessCode(value) {
  return typeof value === 'string' && value.trim().length >= 8 && value.length <= 64;
}

async function deriveAccessKey(code, salt) {
  const key = await crypto.subtle.importKey('raw',encoder.encode(code),'PBKDF2',false,['deriveBits']);
  const bits = await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',
    salt:new Uint8Array(salt),iterations:PBKDF2_ITERATIONS},key,256);
  return new Uint8Array(bits);
}

async function setupAccess(code) {
  const salt = Array.from(crypto.getRandomValues(new Uint8Array(16)));
  return {salt, hash:Array.from(await deriveAccessKey(code,salt)), attempts:[]};
}

async function matchesAccess(code, access) {
  const hash = await deriveAccessKey(code,access.salt);
  let mismatch = 0;
  for(let i=0;i<hash.length;i++) mismatch |= hash[i]^access.hash[i];
  return mismatch===0;
}

function validNickname(value) {
  return value == null || typeof value === 'string' && value.length <= 24 && !/[\p{Cc}\p{Bidi_Control}]/u.test(value);
}

function saveRoom(db, room, revision, touched) {
  return db.prepare('UPDATE rooms SET state = ?, touched = ?, revision = revision + 1 WHERE code = ? AND revision = ?')
    .bind(JSON.stringify(room),touched,room.code,revision).run();
}
const reply = (body, status=200) => Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const fail = (message, status) => reply({error:message},status);
const member = (seat, now, nickname) => ({ seat, nickname:nickname?.trim() || null, token:crypto.randomUUID(), game:newPlayer(), direction:0, lease:0, seen:now, ready:false });
const roomCode = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), v=>v.toString(16).padStart(2,'0')).join('').toUpperCase();
const active = room => room.players.filter(p=>!p.left);
const running = room => room.match && !room.match.ended;
const competing = room => room.bracket && !room.bracket.ended;
const partyActive = room => room.party && !room.party.ended;
const eliminationActive = room => room.elimination && !room.elimination.ended;
const connected = (player, now) => !player.left && now-player.seen<5000;
const currentPair = room => room.bracket?.current &&
  room.bracket.rounds[room.bracket.current.round][room.bracket.current.index];

function roomLimits(room) {
  const limits=ROOM_MODES[room.mode];
  return room.mode==='bottle'?{...limits,min:BOTTLE_VARIANTS[room.bottleVariant??'balanced'].min}:limits;
}

function snapshot(room, player, now, token, revision=0) {
  const match=room.match;
  const door=match?.inspection;
  const inspector=door?.inspector===player.seat;
  const hideGames=!!door&&inspector&&!match.ended;
  const inspection=door ? {
    inspector:door.inspector,
    visit:door.visit?.seat===player.seat?door.visit:null,
    ...(inspector?{nextAt:door.nextAt,targetReady:door.targetReady,busy:!!door.visit}:{}),
    ...(match.ended?{checks:door.checks,catches:door.catches}:{})
  } : undefined;
  const view=door?{...match,inspection}:match;
  return reply({code:room.code, seat:player.seat, mode:room.mode, limits:roomLimits(room), bottleVariant:room.bottleVariant,
    host:active(room)[0]?.seat, protected:!!room.access, now, revision, match:view, inspectionScores:room.inspectionScores, bracket:room.bracket, bottle:room.bottle, elimination:room.elimination, party:room.party,
    players:room.players.map(({seat,nickname,game,seen,ready,left,expert})=>({seat,nickname,game:hideGames?null:game,expert,online:!left&&now-seen<5000,ready,left})),
    ...(token ? {token:player.token} : {})});
}

function reset(player) {
  Object.assign(player,{game:newPlayer(),ready:false,direction:0,lease:0});
}

function startMatch(room, seats, now, mode=room.mode) {
  room.match = newMatch(now,seats,mode,room.players.filter(p=>seats.includes(p.seat)));
  for (const p of room.players) {
    if (seats.includes(p.seat)) reset(p);
  }
  if (room.mode === 'tournament') currentPair(room).state = 'playing';
}

function preparePair(room) {
  const seats = nextPair(room.bracket,new Set(active(room).map(p=>p.seat)));
  for (const player of room.players) {
    player.ready = false;
    if (seats.includes(player.seat)) reset(player);
  }
  return seats;
}

function settleBracket(room) {
  const match = room.match;
  if (!competing(room) || !match?.ended || match.recorded) return;
  const {round,index} = room.bracket.current;
  match.recorded = true;
  if (match.winner === null && active(room).some(p=>match.seats.includes(p.seat))) {
    const pair = currentPair(room);
    pair.state = 'waiting';
    pair.replays++;
  } else {
    completePair(room.bracket,round,index,match.winner);
  }
  preparePair(room);
}

function eliminateDepartures(room) {
  const series=room.elimination;
  if (!eliminationActive(room)) return;
  series.seats=series.seats.filter(seat=>active(room).some(p=>p.seat===seat));
  if (series.seats.length<=1) {
    series.ended=true;
    series.champion=series.seats[0]??null;
  }
}

function settleElimination(room) {
  const {match,elimination:series}=room;
  if (!eliminationActive(room)||!match?.ended||match.recorded) return;
  match.recorded=true;
  const contenders=room.players.filter(p=>series.seats.includes(p.seat));
  const finishers=contenders.filter(p=>p.game.result==='complete');
  // Simultaneous finishers replay unless a single player finished first.
  const removed=finishers.length===1?finishers[0]
    :finishers.length===0?[...contenders].sort((a,b)=>match.moves[a.seat]-match.moves[b.seat]||a.seat-b.seat)[0]:null;
  match.eliminated=removed?.seat??null;
  if (removed) series.seats=series.seats.filter(seat=>seat!==removed.seat);
  eliminateDepartures(room);
}

function settleParty(room) {
  const {party,match}=room;
  if (!partyActive(room)||!match?.ended||match.recorded) return;
  match.recorded=true;
  const available=new Set(active(room).map(p=>p.seat));
  const fieldSize=Object.keys(party.points).length;
  if(match.partyBottle) {
    for(const seat of available) {
      const points=match.winner==null||!match.seats.includes(seat)?fieldSize-0.5
        :match.winner===seat?fieldSize:fieldSize-1;
      party.points[seat]+=points;
    }
  } else {
    for(const {seat,rank} of match.placements) {
      if(available.has(seat)) party.points[seat]+=fieldSize-rank+1;
    }
  }
  if(party.round===party.schedule.length) {
    party.ended=true;
    const best=Math.max(...active(room).map(p=>party.points[p.seat]));
    party.champions=active(room).filter(p=>party.points[p.seat]===best).map(p=>p.seat);
  }
}

function partySchedule(config, size) {
  const modes=config.modes.filter(mode=>partyMinimum(mode)<=size);
  if (!modes.length) return null;
  const schedule=[];
  while(schedule.length<config.rounds){
    const cycle=[...modes];
    if(config.random) {
      const rolls=crypto.getRandomValues(new Uint32Array(cycle.length));
      for(let i=cycle.length-1;i>0;i--){
        const pick=rolls[i]%(i+1);
        [cycle[i],cycle[pick]]=[cycle[pick],cycle[i]];
      }
    }
    schedule.push(...cycle);
  }
  return schedule.slice(0,config.rounds);
}

function settleInspection(room) {
  const {match}=room;
  const door=match?.inspection;
  if(!door||!match.ended||match.recorded) return;
  match.recorded=true;
  if(door.cancelled) return;
  const score=seat=>room.inspectionScores[seat]??={
    catches:0,checks:0,completions:0,rounds:0
  };
  const inspector=score(door.inspector);
  inspector.catches+=door.catches;
  inspector.checks+=door.checks;
  for(const p of room.players.filter(p=>match.seats.includes(p.seat))) {
    const competitor=score(p.seat);
    competitor.rounds++;
    if(p.game.result==='complete') competitor.completions++;
  }
}

function leaveRoom(room, player) {
  player.left = true;
  player.ready = false;
  if(running(room)&&room.match.inspection) {
    const {match}=room;
    if(match.inspection.inspector===player.seat||active(room).length<3) {
      match.inspection.cancelled=true;
      finish(match,room.players.filter(p=>match.seats.includes(p.seat)),'not-enough-players');
    } else if(match.seats.includes(player.seat)) {
      player.game.result??='forfeit';
      if(match.inspection.visit?.seat===player.seat) match.inspection.visit=null;
    }
    return;
  }
  if (room.mode==='elimination') eliminateDepartures(room);
  if (running(room)&&room.match.relay) {
    leaveRelay(room.match,room.players,player.seat);
    settleBottle(room.bottle,room.match,active(room).map(p=>p.seat));
    return;
  }
  if (running(room)&&room.match.rhythm) {
    if (room.players.filter(p=>!p.left&&room.match.seats.includes(p.seat)).length<2) {
      room.match.rhythm.game.result='not-enough-players';
      room.match.ended=true;
    }
    return;
  }
  if (running(room)&&room.match.circle) {
    if (room.match.circle.turn===player.seat || active(room).length<2) {
      passCircleTurn(room.match,room.players);
    }
    return;
  }
  if (running(room) && (!room.match.seats || room.match.seats.includes(player.seat))) {
    const seats = room.match.seats ?? room.players.map(p=>p.seat);
    const contestants = room.players.filter(p=>seats.includes(p.seat));
    player.game.result ??= 'forfeit';
    if (!['biscuit','agreement','tease'].includes(room.mode) && (contestants.filter(p=>!p.left).length<=1 || contestants.every(p=>p.game.result))) {
      finish(room.match,contestants,'opponent-finished');
    }
    settleBracket(room);
    settleBottle(room.bottle,room.match,active(room).map(p=>p.seat));
  } else if (competing(room) && !running(room)) {
    preparePair(room);
  }
  if (!running(room) && !competing(room) && room.mode === 'duel') {
    room.match = null;
    room.players = active(room);
    for (const p of room.players) reset(p);
  }
}

export async function roomApi(request, db) {
  const path = new URL(request.url).pathname;
  if (request.method !== 'POST') return fail('Use POST for room actions.',405);
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return fail('Open the game from its own link.',403);
  let data;
  try { data = await request.json(); } catch { return fail('Invalid room request.',400); }
  if (!data || typeof data !== 'object') return fail('Invalid room request.',400);
  if (path === '/api/create') {
    const mode = data.mode ?? 'duel';
    if (!Object.hasOwn(ROOM_MODES,mode)) return fail('Choose a valid room mode.',400);
    if (!validNickname(data.nickname)) return fail('Use a nickname of up to 24 characters.',400);
    if (data.accessCode!=null && !validAccessCode(data.accessCode)) return fail('Use an access code of 8–64 characters.',400);
    const bottleVariant=mode==='bottle'?(data.bottleVariant??'balanced'):undefined;
    if (bottleVariant!==undefined&&!Object.hasOwn(BOTTLE_VARIANTS,bottleVariant)) {
      return fail('Choose a valid bottle variant.',400);
    }
    let partyConfig;
    if(mode==='party') {
      const config=data.party;
      if(!PARTY_LENGTHS.includes(config?.rounds)||!Array.isArray(config?.modes)||!config.modes.length||
        config.modes.length>PARTY_MODES.length||!config.modes.every(mode=>PARTY_MODES.includes(mode))) {
        return fail('Choose a championship length and at least one eligible round format.',400);
      }
      partyConfig={rounds:config.rounds,modes:[...new Set(config.modes)],random:config.random===true};
    }
    const access = data.accessCode==null ? null : await setupAccess(data.accessCode);
    const now = Date.now();
    await db.prepare('DELETE FROM rooms WHERE touched < ?').bind(now-MAX_IDLE).run();
    const player = member(1,now,data.nickname);
    const room = {code:roomCode(), mode, bottleVariant, partyConfig, players:[player], match:null, bracket:null, nextSeat:2, access};
    await db.prepare('INSERT INTO rooms VALUES (?,0,?,?)').bind(room.code,now,JSON.stringify(room)).run();
    return snapshot(room,player,now,true);
  }
  const operation = path.slice(5);
  if (!['join','sync','ready','start','leave','inspect'].includes(operation)) return fail('Unknown room action.',404);
  if (typeof data.code !== 'string' || !/^[0-9A-F]{20}$/.test(data.code)) return fail('Check the room code and try again.',400);
  let accessVerified = false;
  for (let attempt=0;attempt<15;attempt++) {
    const row = await db.prepare('SELECT revision, touched, state FROM rooms WHERE code = ?').bind(data.code).first();
    const now = Math.max(Date.now(),row?.touched ?? 0);
    if (!row || now-row.touched>MAX_IDLE) return fail('That room has expired or does not exist.',404);
    const room = JSON.parse(row.state);
    room.mode ??= 'duel';
    room.bracket ??= null;
    let player = active(room).find(p=>p.token===data.token);
    advance(room,now);
    settleBracket(room);
    settleBottle(room.bottle,room.match,active(room).map(p=>p.seat));
    settleElimination(room);
    settleParty(room);
    settleInspection(room);
    if (operation === 'join' && !player) {
      if (running(room) || competing(room) || eliminationActive(room) || partyActive(room)) return fail('The room is playing. Try again after the round or tournament.',409);
      if (active(room).length>=ROOM_MODES[room.mode].max) return fail('This room is full.',409);
      if (!validNickname(data.nickname)) return fail('Use a nickname of up to 24 characters.',400);
      if (room.access && !accessVerified) {
        if (!validAccessCode(data.accessCode)) return fail('Enter the room access code.',401);
        const recent = room.access.attempts.filter(time=>now-time<ATTEMPT_WINDOW);
        if (recent.length>=MAX_ATTEMPTS) {
          const seconds = Math.max(1,Math.ceil((recent[0]+ATTEMPT_WINDOW-now)/1000));
          return Response.json({error:'Too many access-code attempts. Try again shortly.'},{
            status:429,headers:{'Cache-Control':'no-store','Retry-After':String(seconds)}
          });
        }
        room.access.attempts = [...recent,now];
        // Reserve before hashing. A competing request must retry from the saved revision.
        const reserved = await saveRoom(db,room,row.revision,row.touched);
        if (!reserved.meta.changes) continue;
        if (!await matchesAccess(data.accessCode,room.access)) return fail('Incorrect room access code.',401);
        accessVerified=true;
        continue;
      }
      room.nextSeat ??= Math.max(0,...room.players.map(p=>p.seat),...(room.match?.seats??[]))+1;
      const seat = room.nextSeat++;
      room.players = active(room);
      player = member(seat,now,data.nickname);
      room.players.push(player);
    }
    if (!player) return fail('Join this room again.',403);
    player.seen=now;
    const canMove=room.match?.relay
      ? room.match.relay.some(team=>!team.game.result&&team.turn===player.seat&&room.match.tick>=team.untilTick)
      : !room.match?.circle||room.match.circle.turn===player.seat;
    if (operation==='sync' && [-1,0,1].includes(data.direction) && canMove) {
      player.direction=data.direction;
      player.lease=now+750;
    }
    if (operation==='inspect') {
      const match=room.match;
      if(match?.inspection?.inspector!==player.seat) return fail('Only the inspector can choose a door.',403);
      const target=active(room).find(p=>p.seat===data.target&&match.seats.includes(p.seat));
      if(!target||!connected(target,now)||target.game.result) return fail('Choose an active competitor.',400);
      if(!inspectDoor(match,target.seat,now)) return fail('Wait before inspecting this door again.',409);
    }
    if (operation==='ready' && !running(room) && !(room.bottle&&room.bottle.champion==null)) {
      const pair = competing(room) ? currentPair(room).seats : null;
      const series=eliminationActive(room)?room.elimination:null;
      const roster = active(room).filter(p=>(!pair||pair.includes(p.seat))&&(!series||series.seats.includes(p.seat)));
      if (roster.length < (pair || series ? 2 : roomLimits(room).min)) {
        return fail('Wait for more players to join.',409);
      }
      if (!roster.includes(player)) return fail('Watch this match while you wait for your turn.',409);
      player.ready=true;
      if(room.mode==='handicap') player.expert=data.expert===true;
      if ((pair || room.mode==='duel') && roster.every(p=>p.ready&&connected(p,now))) {
        startMatch(room,roster.map(p=>p.seat),now);
      }
    }
    if (operation==='start') {
      const roster = active(room);
      if (room.mode==='duel' || running(room) || competing(room)) return fail('A match is already scheduled or in progress.',409);
      const continuing=room.bottle&&room.bottle.champion==null;
      const chooser=continuing&&room.bottle.variant==='grudge'
        ?roster.find(p=>p.seat===room.bottle.chooser&&connected(p,now)):null;
      if (player!==(chooser??roster[0])) return fail(chooser
        ?'The previous loser chooses the next opponent.':'Only the room host can start this mode.',403);
      if (chooser&&!roster.some(p=>p!==chooser&&p.seat===data.opponent&&connected(p,now))) {
        return fail('Choose a connected opponent.',400);
      }
      const series=eliminationActive(room)?room.elimination:null;
      const eligible=continuing?roster.filter(p=>connected(p,now))
        :series?roster.filter(p=>series.seats.includes(p.seat)):roster;
      if (room.mode==='relay'&&eligible.length%2) return fail('Relay needs 4, 6 or 8 players.',409);
      if (eligible.length<(series?2:roomLimits(room).min)) return fail('Wait for more connected players.',409);
      if (!continuing && eligible.some(p=>!p.ready||!connected(p,now))) {
        return fail('Wait for everyone to ready up.',409);
      }
      if (room.mode==='tournament') {
        room.bracket=createBracket(roster.map(p=>p.seat));
        room.match=null;
        const seats=preparePair(room);
        startMatch(room,seats,now);
      } else if (room.mode==='inspection') {
        const last=room.match?.inspection?.inspector??0;
        const inspector=eligible.find(p=>p.seat>last)??eligible[0];
        const seats=eligible.filter(p=>p!==inspector).map(p=>p.seat);
        startMatch(room,seats,now);
        reset(inspector);
        room.inspectionScores??={};
        room.match.inspection={inspector:inspector.seat,nextAt:room.match.start,targetReady:{},visit:null,checks:0,catches:0};
      } else if (room.mode==='party') {
        const seats=eligible.map(p=>p.seat);
        if(!partyActive(room)) {
          const schedule=partySchedule(room.partyConfig,seats.length);
          if(!schedule) return fail('None of the selected formats support this player count.',409);
          room.party={schedule,round:0,points:Object.fromEntries(seats.map(seat=>[seat,0])),ended:false};
          room.partySpin={variant:'balanced',round:0,appearances:{}};
        }
        const mode=room.party.schedule[room.party.round++];
        const variant=PARTY_BOTTLE_MODES[mode];
        if(variant) {
          room.partySpin??={variant:'balanced',round:0,appearances:{}};
          const contestants=spinBottle(room.partySpin,seats);
          for(const p of eligible) p.ready=false;
          startMatch(room,contestants,now,bottleRoundMode(variant));
          room.match.partyBottle=mode;
        } else {
          startMatch(room,seats,now,mode);
        }
      } else if (room.mode==='bottle') {
        if (!continuing) room.bottle={
          variant:room.bottleVariant??'balanced',round:0,scores:{},appearances:{},champion:null,target:BOTTLE_TARGET
        };
        const seats=spinBottle(room.bottle,eligible.map(p=>p.seat),data.opponent);
        for(const p of roster) p.ready=false;
        startMatch(room,seats,now,bottleRoundMode(room.bottle.variant));
      } else {
        const seats=eligible.map(p=>p.seat);
        if (room.mode==='elimination') {
          if (!series) room.elimination={seats,round:0,ended:false,champion:null};
          room.elimination.round++;
        }
        startMatch(room,seats,now);
      }
    }
    if (operation==='leave') {
      leaveRoom(room,player);
      settleInspection(room);
      settleParty(room);
      if (partyActive(room)&&active(room).length<Math.max(2,...room.party.schedule.slice(room.party.round)
        .map(partyMinimum))) {
        room.party.ended=true;
        room.party.champions=[];
        room.party.cancelled=true;
        if (running(room)) finish(room.match,room.players.filter(p=>room.match.seats.includes(p.seat)),'not-enough-players');
      }
    }
    const saved = await saveRoom(db,room,row.revision,now);
    if (saved.meta.changes) return snapshot(room,player,now,operation==='join',row.revision+1);
  }
  return fail('The room is busy. Try again in a moment.',503);
}
