// Independent rounds share the C64 step function, with per-format scoring.
export const ARCADE_MODES = {
  marathon:{min:2,max:8,name:'Marathon',duration:120000,help:'Keep moving. The fatigue limit tightens every 30 seconds.'},
  sudden:{min:2,max:8,name:'Sudden Death',help:'Reverse before hitting a travel limit. A long pause or reaching red eliminates you.'},
  agreement:{min:2,max:8,name:"Gentleman's Agreement",hideClock:true,help:'Finish as close to 60 seconds as you can. The clock is hidden.'},
  handicap:{min:2,max:8,name:'Handicap',help:'Experienced players can select a stricter fatigue limit before readying up.'},
  tease:{min:2,max:8,name:'The Tease',help:'Stay at 7/8 for as long as possible. Reaching 8/8 disqualifies you.'},
  blind:{min:2,max:8,name:'Blind Stroker',hideClock:true,hideProgress:true,help:'Play by the animation and sound. The meters come back at the result.'},
  roulette:{min:3,max:8,name:'Stroker Roulette',help:'Timing rules change for everyone every 15 seconds.'}
};

const ROULETTE_POCKETS = [
  {name:'Steady',limit:21,decay:9},
  {name:'Caution',limit:18,decay:9},
  {name:'Recovery',limit:21,decay:6}
];

export function createArcade(mode, players){
  const rule=ARCADE_MODES[mode];
  if(!rule) return null;
  const arcade={players:Object.fromEntries(players.map(({seat,expert})=>[
    seat,{expert:!!expert,idle:0,survived:0,atSeven:0,bestSeven:0}
  ]))};
  if(mode==='roulette'){
    const pockets=[...ROULETTE_POCKETS];
    const numbers=crypto.getRandomValues(new Uint32Array(pockets.length));
    arcade.pockets=Array.from(numbers,n=>pockets.splice(n%pockets.length,1)[0]);
    arcade.phase=arcade.pockets[0].name;
  }
  return arcade;
}

function sortSurvival(stats, a, b) {
  return stats[b.seat].survived-stats[a.seat].survived;
}

function targetDistance(player, stepMs) {
  return player.game.finishedAt==null ? Infinity : Math.abs(Math.round(player.game.finishedAt*stepMs)-60000);
}

function compareAgreement(a,b,stepMs) {
  const x=targetDistance(a,stepMs),y=targetDistance(b,stepMs);
  return x===y?0:x<y?-1:1;
}

function teaseTicks(player,stats) {
  return player.game.result==='finished-too-soon' ? -1 : stats[player.seat].bestSeven;
}

export function arcadeRanking(match) {
  const stats=match.arcade?.players;
  switch(match.mode) {
    case 'marathon':
    case 'sudden':
      return (a,b)=>sortSurvival(stats,a,b);
    case 'agreement':
      return (a,b)=>compareAgreement(a,b,match.stepMs);
    case 'tease':
      return (a,b)=>teaseTicks(b,stats)-teaseTicks(a,stats);
    default:
      return undefined;
  }
}

export function arcadeMetric(match,player) {
  const stats=match.arcade?.players[player.seat];
  if(!stats) return null;
  if(match.mode==='marathon'||match.mode==='sudden') return Math.round(stats.survived*match.stepMs);
  if(match.mode==='tease') return Math.round(Math.max(0,teaseTicks(player,match.arcade.players))*match.stepMs);
  return null;
}

export function playArcadeTick(match, players, time, finalTick, step, finish) {
  const {mode,tick,stepMs,arcade}=match;
  const elapsed=Math.round(tick*stepMs);
  const pocket=mode==='roulette' ? arcade.pockets[Math.floor(elapsed/15000)%arcade.pockets.length] : null;
  if(pocket) arcade.phase=pocket.name;
  const survival=mode==='marathon'||mode==='sudden';

  for(const player of players) {
    const p=player.game,stats=arcade.players[player.seat];
    if(p.result) continue;
    const direction=time<=player.lease?player.direction:0;
    const next=p.position+direction;
    const moved=!!direction&&next>=0&&next<=4;
    stats.idle=moved?0:stats.idle+1;
    if(mode==='sudden'&&(direction&&!moved||Math.round(stats.idle*stepMs)>=1250)){
      p.result='timing-mistake';
      continue;
    }
    if(mode==='marathon'&&Math.round(stats.idle*stepMs)>=5000){
      p.result='inactive';
      continue;
    }
    const limit=mode==='sudden'?16: mode==='marathon'?21-Math.min(3,Math.floor(elapsed/30000))
      :mode==='handicap'&&stats.expert?18:pocket?.limit;
    step(p,direction,limit,pocket?.decay);
    if(mode==='sudden'&&p.result==='too-fast') p.result='timing-mistake';
    if(mode==='marathon'&&p.result==='complete'){
      p.stage=7;
      p.result=null;
    }
    if(mode==='tease'){
      if(p.result==='complete') p.result='finished-too-soon';
      stats.atSeven=p.stage===7?stats.atSeven+1:0;
      stats.bestSeven=Math.max(stats.bestSeven,stats.atSeven);
    }
    if(!p.result||p.result==='complete') stats.survived++;
    if(p.result==='complete') p.finishedAt=tick;
  }

  const finished=players.some(p=>p.game.result==='complete');
  const active=players.filter(p=>!p.game.result).length;
  const scoresIndependently=mode==='agreement'||mode==='tease';
  if(finalTick||active===0||survival&&active===1||finished&&!scoresIndependently) {
    finish(match,players,finished&&!scoresIndependently?'opponent-finished':'timeout');
  }
}
