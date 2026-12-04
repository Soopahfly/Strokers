import { advance, newMatch, newPlayer } from './game.mjs';
const MAX_IDLE = 2 * 60 * 60 * 1000;
const reply = (body, status=200) => Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const fail = (message, status) => reply({error:message},status);
const member = (seat, now) => ({ seat, token:crypto.randomUUID(), game:newPlayer(), direction:0, lease:0, seen:now, ready:false });
const roomCode = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), v=>v.toString(16).padStart(2,'0')).join('').toUpperCase();
function snapshot(room, player, now, token) {
  return reply({code:room.code, seat:player.seat, now, match:room.match,
    players:room.players.map(({seat,game,seen,ready})=>({seat,game,online:now-seen<5000,ready})), ...(token ? {token:player.token} : {})});
}

export async function roomApi(request, db) {
  const path = new URL(request.url).pathname;
  if (request.method !== 'POST') return fail('Use POST for room actions.',405);
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return fail('Open the game from its own link.',403);
  let data;
  try { data = await request.json(); } catch { return fail('Invalid room request.',400); }
  if (!data || typeof data !== 'object') return fail('Invalid room request.',400);
  const now = Date.now();
  if (path === '/api/create') {
    await db.prepare('DELETE FROM rooms WHERE touched < ?').bind(now-MAX_IDLE).run();
    const player = member(1,now);
    const room = {code:roomCode(), players:[player], match:null};
    await db.prepare('INSERT INTO rooms VALUES (?,0,?,?)').bind(room.code,now,JSON.stringify(room)).run();
    return snapshot(room,player,now,true);
  }
  const operation = path.slice(5);
  if (!['join','sync','ready','leave'].includes(operation)) return fail('Unknown room action.',404);
  if (typeof data.code !== 'string' || !/^[0-9A-F]{20}$/.test(data.code)) return fail('Check the room code and try again.',400);
  for (let attempt=0;attempt<10;attempt++) {
    const row = await db.prepare('SELECT revision, touched, state FROM rooms WHERE code = ?').bind(data.code).first();
    if (!row || now-row.touched>MAX_IDLE) return fail('That room has expired or does not exist.',404);
    const room = JSON.parse(row.state);
    let player = room.players.find(p=>p.token===data.token);
    if (operation === 'join' && !player) {
      if (room.players.length===2) return fail('This room already has two players.',409);
      const seat = room.players.length && room.players[0].seat===1 ? 2 : 1;
      player = member(seat,now);
      room.players.push(player);
    }
    if (!player) return fail('Join this room again.',403);
    advance(room,now);
    player.seen=Math.max(player.seen,now);
    if (operation==='sync' && [-1,0,1].includes(data.direction)) {
      player.direction=data.direction;
      player.lease=now+750;
    }
    if (operation==='ready' && (!room.match || room.match.ended)) {
      if (room.players.length!==2) return fail('Wait for the second player to join.',409);
      player.ready=true;
      if (room.players.every(p=>p.ready)) {
        room.match=newMatch(now);
        for (const p of room.players) Object.assign(p,{game:newPlayer(),ready:false,direction:0,lease:0});
      }
    }
    if (operation==='leave') {
      room.players=room.players.filter(p=>p!==player);
      room.match=null;
      for (const p of room.players) Object.assign(p,{game:newPlayer(),ready:false,direction:0,lease:0});
    }
    const saved = await db.prepare('UPDATE rooms SET state = ?, touched = ?, revision = revision + 1 WHERE code = ? AND revision = ?')
      .bind(JSON.stringify(room),now,data.code,row.revision).run();
    if (saved.meta.changes) return snapshot(room,player,now,operation==='join');
  }
  return fail('The room is busy. Try again in a moment.',503);
}
