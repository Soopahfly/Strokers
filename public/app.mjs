import {ARCADE_MODES} from '/arcade-modes.mjs';
import {practiceCue} from '/practice.mjs';
import {STEP,ROUND,SOLO_ROUND,newPlayer,step,tickCount,isLastSecondWin} from '/game.mjs';
import {DOOR_ROUND,newDoorWatch,stepDoorWatch,doorCue} from '/door-watch.mjs';
import {BOTTLE_VARIANTS} from '/bottle.mjs';
import {WIDTH,HEIGHT,SCENE_BYTES,CYLINDER_COLOURS,createDisplay,clockMarks,rgba,cylinderTip,createConfetti} from '/c64-video.mjs';
const el = id => document.getElementById(id);
const canvas=el('scene'), ctx=canvas.getContext('2d');
const confettiContext=el('confetti').getContext('2d');
const colourPicker=el('cylinder-colour');
try {
  const saved=localStorage.getItem('strokers-cylinder-colour');
  if(Object.hasOwn(CYLINDER_COLOURS,saved)) colourPicker.value=saved;
} catch {}
colourPicker.onchange=()=>{
  try {localStorage.setItem('strokers-cylinder-colour',colourPicker.value);} catch {}
};
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
let sceneFrame, roundEffect, lastEffect;
let doorWatch=null;
let guided=false, guideStarted=false, practiceDirection=0;
let display;
let painted='', room=null, token=null, local=null, soloFrom=0, soloTick=0, difference=0;
let sound=null, musicOn=true, melody=0, musicAt=0;
let tune=[];
fetch('/tune.json').then(r=>r.json()).then(data=>{tune=data;}).catch(()=>{});
const held=new Set();
let touch=0, inFlight=false, pending=false, lastSync=0, failures=0, session=0, busy=false;
const bars=Array.from({length:8},()=>el('segments').appendChild(document.createElement('i')));
const notice = text=>{el('notice').textContent=text;el('notice').hidden=!text;};
const direction=()=>touch || Number(held.has('a')||held.has('arrowdown'))-Number(held.has('q')||held.has('arrowup'));

async function loadGraphics(path, size) {
  const response=await fetch(path);
  if(!response.ok) throw new Error('C64 artwork unavailable.');
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(bytes.length!==size) throw new Error('The C64 artwork is incomplete.');
  return bytes;
}
loadGraphics('/c64-scene.bin',SCENE_BYTES)
  .then(data=>{display=createDisplay(data);}).catch(error=>notice(error.message));
loadGraphics('/c64-title.bin',320*40).then(data=>{
  const title=el('c64-title');
  title.getContext('2d').putImageData(new ImageData(rgba(data),320,40),0,0);
  title.hidden=false;
  el('title-fallback').hidden=true;
}).catch(()=>{});

async function api(action,data={}) {
  const response=await fetch('/api/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const payload=await response.json();
  if (!response.ok) throw new Error(payload.error||'The room service is unavailable.');
  return payload;
}
function accept(value) {
  if(room?.code===value.code && room.revision>value.revision) return;
  room=value;
  token=value.token||token;
  difference=value.now-Date.now();
  failures=0;
}
function storeRoom() {
  sessionStorage.setItem('strokes-room',JSON.stringify({code:room.code,token}));
}
async function joinRoom(action,data) {
  if (busy || room) return;
  busy=true;
  notice('');
  const generation=++session;
  try {
    accept(await api(action,data));
    if (generation!==session) return;
    storeRoom();
    el('create-access').value='';
    el('join-access').value='';
    local=null;
    held.clear();touch=0;
    lastSync=0;
    const url=new URL(location.href);
    url.searchParams.set('room',room.code);
    history.replaceState(null,'',url);
  } catch(e){notice(e.message);}
  finally {busy=false;}
}
async function sync() {
  if (!room || busy) return;
  if (inFlight) {pending=true;return;}
  inFlight=true;
  lastSync=performance.now();
  const generation=session;
  try {
    const value=await api('sync',{code:room.code,token,direction:direction()});
    if(generation===session){
      const wasReconnecting=failures>=2;
      accept(value);
      if(wasReconnecting) notice('');
    }
  }catch(e) {
    if(generation===session && ++failures>=2) notice('Reconnecting… '+e.message);
  }finally{
    inFlight=false;
    if(pending){pending=false;sync();}
  }
}
function changed(){if(room) sync();}
function released(){held.clear();touch=0;changed();}
window.addEventListener('blur',released);
document.addEventListener('visibilitychange',()=>{if(document.hidden) released();});
for(const name of ['keydown','keyup']) window.addEventListener(name,event=>{
  const key=event.key.toLowerCase();
  if(!['q','a','arrowup','arrowdown'].includes(key))return;
  if(name==='keydown' && (event.target.closest('input,textarea,select')||event.ctrlKey||event.metaKey||event.altKey))return;
  if(key.startsWith('arrow'))event.preventDefault();
  if(event.repeat)return;
  if(name==='keydown') held.add(key); else held.delete(key);
  changed();
});
for(const [id,value] of [['up',-1],['down',1]]) {
  const button=el(id);
  button.addEventListener('pointerdown',event=>{button.setPointerCapture(event.pointerId);touch=value;changed();});
  for(const name of ['pointerup','pointercancel','lostpointercapture']) button.addEventListener(name,()=>{if(touch===value){touch=0;changed();}});
  button.addEventListener('keydown',event=>{if([' ','Enter'].includes(event.key)){event.preventDefault();touch=value;changed();}});
  button.addEventListener('keyup',event=>{if([' ','Enter'].includes(event.key)){event.preventDefault();touch=0;changed();}});
}
el('bottle-format').replaceChildren(...Object.entries(BOTTLE_VARIANTS).map(([id,variant])=>new Option(
  variant.name+(variant.min===4?' · 4–8 players':''),id
)));
el('room-mode').onchange=()=>{
  el('party-format-field').hidden=el('room-mode').value!=='party';
  el('bottle-format-field').hidden=el('room-mode').value!=='bottle';
  const help=ARCADE_MODES[el('room-mode').value]?.help;
  el('create-mode-help').textContent=help||'';
  el('create-mode-help').hidden=!help;
};
el('protect-room').onchange=()=>{
  el('create-access-field').hidden=!el('protect-room').checked;
};
el('create').onclick=()=>{
  const accessCode=el('protect-room').checked ? el('create-access').value : null;
  if (accessCode!==null && accessCode.trim().length<8) {
    notice('Use a room access code of at least 8 characters.');
    el('create-access').focus();
    return;
  }
  const mode=el('room-mode').value;
  const party=mode==='party'?{
    rounds:Number(el('party-rounds').value),modes:[...el('party-modes').selectedOptions].map(option=>option.value),
    random:el('party-random').checked
  }:undefined;
  joinRoom('create',{mode,nickname:el('nickname').value,accessCode,bottleVariant:el('bottle-format').value,party});
};
el('join').onsubmit=event=>{
  event.preventDefault();
  const code=el('code').value.trim().toUpperCase();
  const saved=sessionStorage.getItem('strokes-room');
  let previous;
  try{previous=JSON.parse(saved);}catch{}
  joinRoom('join',{code,token:previous?.code===code?previous.token:null,
    nickname:el('nickname').value,accessCode:el('join-access').value});
};
async function roomAction(action){
  if (!room||busy) return;
  busy=true;
  try{accept(await api(action,{code:room.code,token,expert:el('expert').checked,opponent:Number(el('bottle-opponent').value),target:Number(el('inspection-target').value)}));notice('');}
  catch(e){notice(e.message);}
  finally{busy=false;}
}
el('inspect-door').onclick=()=>roomAction('inspect');
el('ready').onclick=()=>roomAction('ready');
el('start-match').onclick=()=>roomAction('start');
el('leave').onclick=async()=>{
  if(!room||busy)return;
  busy=true;
  const prev=room; const prevToken=token;
  try{
    await api('leave',{code:prev.code,token:prevToken});
    session++;room=null;token=null;
    sessionStorage.removeItem('strokes-room');
    history.replaceState(null,'',location.pathname);
    released(); notice('');
  }catch(e){notice(e.message);}
  finally{busy=false;}
};
el('invite').onclick=async()=>{
  const link=new URL(location.pathname,location.origin);
  link.searchParams.set('room',room.code);
  try{await navigator.clipboard.writeText(link.href);notice(room.protected?'Invite link copied. Share the access code separately.':'Invite link copied.');}
  catch{notice('Share this room code: '+room.code);}
};
function startSolo(mode) {
  guided=mode==='guided';
  doorWatch=mode==='door'?newDoorWatch():null;
  guideStarted=false;
  practiceDirection=0;
  local=newPlayer();
  soloFrom=performance.now()+(guided?0:3000);
  soloTick=0;
  held.clear();
  touch=0;
}
el('solo').onclick=()=>startSolo('classic');
el('guided').onclick=()=>startSolo('guided');
el('door-solo').onclick=()=>startSolo('door');
let cameoAnimation, activeVoice, spuffRound;
const spuffVoice=new Audio('/spuff.mp3');

const cameoActor=el('cameo-actor');
const spuffPortrait=el('spuff-cameo');
const kingyPortrait=el('kingy-cameo');
const kingyPhrase=el('kingy-phrase');

function playCameo(portrait, voice) {
  cameoAnimation?.cancel();
  activeVoice?.pause();
  spuffPortrait.hidden=portrait!==spuffPortrait;
  if(kingyPortrait){
    kingyPortrait.hidden=portrait!==kingyPortrait;
    kingyPhrase.hidden=kingyPortrait.hidden;
  }
  cameoActor.hidden=false;
  const aside='translate(100%, 45%)';
  const visible='translate(0, 0)';
  const keyframes=reducedMotion.matches
    ? [{transform:visible},{transform:visible}]
    : [{transform:aside},{transform:visible,offset:.15},{transform:visible,offset:.8},{transform:aside}];
  cameoAnimation=cameoActor.animate(keyframes,{duration:1400});
  cameoAnimation.onfinish=()=>{cameoActor.hidden=true;};

  if(musicOn){
    activeVoice=voice;
    voice.currentTime=0;
    voice.play().catch(()=>{});
  }
}

function playSpuff() {
  playCameo(spuffPortrait,spuffVoice);
}
el('spuff')?.addEventListener('click',playSpuff);

const kingyButton=el('kingy');
if(kingyButton){
  const lines=[
    {id:'wank',text:'Wank!',voice:new Audio('/kingy-wank.mp3')},
    {id:'get-in-the-sea',text:'Get in the sea!',voice:new Audio('/kingy-get-in-the-sea.mp3')}
  ];
  kingyButton.onclick=()=>{
    const {id,text,voice}=lines[Math.floor(Math.random()*lines.length)];
    kingyPhrase.src='/kingy-bubble-'+id+'.png';
    kingyPhrase.dataset.line=id;
    kingyPhrase.alt=text;
    playCameo(kingyPortrait,voice);
  };
}

async function resumeSound() {
  sound??=new AudioContext();
  if(sound.state!=='running') await sound.resume();
}

function unlockSound(event) {
  if(musicOn&&sound?.state!=='running'&&!event.target.closest?.('#sound')){
    resumeSound().catch(()=>{});
  }
}
window.addEventListener('click',unlockSound,{capture:true});
window.addEventListener('keydown',unlockSound,{capture:true});

el('sound').onclick=()=>{
  musicOn=!musicOn;
  if(musicOn) resumeSound().catch(()=>notice('Audio is unavailable in this browser.'));
  else activeVoice?.pause();
  el('sound').ariaPressed=String(musicOn);
  el('sound').textContent=musicOn?'Sound on':'Sound off';
};
const resultText={
  complete:'Full progress!',
  'too-fast':'Too fast. Pause when the warning turns red.',
  timeout:'Time up.',
  caught:'Caught moving with the door open. Watch the footsteps and release sooner.',
  'opponent-finished':'Another player finished first.',
  forfeit:'Forfeit.',
  'timing-mistake':'Eliminated by a timing mistake.',
  inactive:'Eliminated for inactivity.',
  'finished-too-soon':'Disqualified for reaching 8/8.',
  'not-enough-players':'The round ended after players left.'
};
const modeNames={duel:'Head to head',race:'Free-for-all',party:'Party Championship',inspection:'Mum’s Coming!',biscuit:'Soggy Biscuit',tournament:'Tournament',bottle:'Spin the Bottle','bottle-roulette':'Bottle Roulette',circle:'Circle Jerk',rhythm:'Synchronised Strokers',relay:'Relay',elimination:'Premature Elimination',...Object.fromEntries(Object.entries(ARCADE_MODES).map(([id,mode])=>[id,mode.name]))};
let playerMarkup='', bracketMarkup='', resultsMarkup='';
const label=seat=>seat===room.seat?'You':room.players.find(p=>p.seat===seat)?.nickname||'Player '+seat;
function sectionList(element,title,items) {
  const heading=document.createElement('h2');
  heading.textContent=title;
  const list=document.createElement('ul');
  for (const {text,style} of items) {
    const li=document.createElement('li');
    li.textContent=text;
    li.className=style||'';
    list.append(li);
  }
  element.replaceChildren(heading,list);
}

function grudgeChooser(bottle, roster) {
  return bottle?.variant==='grudge'&&bottle.champion==null
    ? roster.find(p=>p.seat===bottle.chooser&&p.online) : null;
}

function renderRoom(match, bracket, roster, yours) {
  const bottle=room.bottle;
  const door=match?.inspection;
  const circle=match?.circle;
  const series=room.elimination;
  const relay=match?.relay;
  const markup=JSON.stringify([room.seat,bottle?.scores,series,relay?.map(team=>[team.turn,team.game.stage]),match?.seats,circle?.turn,match?.ended,roster.map(({seat,nickname,online,ready,game})=>[seat,nickname,online,ready,game?.stage,door?.inspector])]);
  if(markup!==playerMarkup){
    playerMarkup=markup;
    el('players').replaceChildren(...roster.map(player=>{
      const row=document.createElement('div');
      row.className='player';
      const name=document.createElement('strong');
      name.textContent=player.seat===room.seat&&player.nickname?player.nickname+' (you)':label(player.seat);
      const value=document.createElement('span');
      const teamIndex=relay?.findIndex(team=>team.seats.includes(player.seat));
      const team=relay?.[teamIndex];
      const score=door&&player.seat===door.inspector?'Inspector'
        : door&&!player.game?'Door closed' : team ? 'Team '+(teamIndex+1)+' · '+team.game.stage+'/8'+(!match.ended&&team.turn===player.seat?' · Taking a turn':'')
        : series&&!series.seats.includes(player.seat)?'Eliminated' : circle ? (match.ended?'Finished':player.seat===circle.turn?'Taking a turn':'Waiting for turn')
        : bottle ? (bottle.scores[player.seat]??0)+' wins' : player.game.stage+'/8';
      const dueling=bottle&&match&&!match.ended&&match.seats.includes(player.seat);
      value.textContent=player.online?(dueling?'Dueling · ':player.ready?'Ready · ':'')+score:'Disconnected';
      row.append(name,value);return row;
    }));
  }
  el('room-code').textContent=room.code;
  el('room-mode-name').textContent=modeNames[room.mode]+' · '+roster.length+'/'+room.limits.max+' players'+(room.protected?' · Access code required':'');
  const playing=match&&!match.ended;
  const help=room.mode==='relay'?'Two teams race. Control passes at stages 3, 5 and 7.'
    :room.mode==='elimination'?'First to finish goes out. If time runs out, the player who moved least goes out.'
    :ARCADE_MODES[room.mode]?.help;
  el('room-mode-help').hidden=!help;
  el('room-mode-help').textContent=help||'';
  el('expert-choice').hidden=room.mode!=='handicap'||!!playing;
  el('expert').disabled=!!yours?.ready;
  const inBracket=bracket&&!bracket.ended;
  const pair=inBracket&&bracket.current ? bracket.rounds[bracket.current.round][bracket.current.index] : null;
  const nextSpin=bottle&&bottle.champion==null;
  const eligible=series&&!series.ended?roster.filter(p=>series.seats.includes(p.seat)):roster;
  const minimum=series&&!series.ended?2:room.limits.min;
  el('ready').hidden=!!nextSpin||!eligible.includes(yours);
  el('ready').disabled=busy||playing||eligible.length<minimum&&!inBracket||!!yours?.ready||!!(pair&&!pair.seats.includes(room.seat));
  el('ready').textContent=yours?.ready?'Ready':pair?.replays?'Ready for replay':match?.ended&&!inBracket?'Ready for rematch':'Ready up';
  const chooser=grudgeChooser(bottle,roster);
  const startsNext=chooser?.seat??room.host;
  el('start-match').hidden=room.mode==='duel'||startsNext!==room.seat||!!playing||!!inBracket;
  const pick=!!chooser&&!playing&&chooser.seat===room.seat;
  el('bottle-opponent-field').hidden=!pick;
  if(pick){
    const opponents=roster.filter(p=>p.online&&p.seat!==chooser.seat);
    const select=el('bottle-opponent');
    const value=select.value;
    const options=opponents.map(p=>[p.seat,label(p.seat)]);
    const key=JSON.stringify(options);
    if(select.dataset.options!==key){
      select.dataset.options=key;
      select.replaceChildren(...options.map(([seat,name])=>new Option(name,seat)));
      if(opponents.some(p=>String(p.seat)===value)) select.value=value;
    }
  }
  el('start-match').disabled=busy||(nextSpin
    ? roster.filter(p=>p.online).length<room.limits.min
    : eligible.length<minimum||room.mode==='relay'&&eligible.length%2!==0||!eligible.every(p=>p.ready&&p.online));
  el('start-match').textContent=room.mode==='bottle'?(pick?'Challenge opponent':nextSpin?'Spin again':'Spin the bottle')
    :room.mode==='tournament'?'Start tournament':(series&&!series.ended||room.party&&!room.party.ended)?'Start next round':'Start match';

  const inspect=!!door&&!match.ended&&door.inspector===room.seat;
  const now=Date.now()+difference;
  el('inspection-panel').hidden=!inspect;
  if(inspect){
    const options=roster.filter(p=>match.seats.includes(p.seat)&&p.online)
      .map(p=>[p.seat,label(p.seat),now<(door.targetReady[p.seat]??0)]);
    const select=el('inspection-target');
    const key=JSON.stringify(options);
    if(select.dataset.options!==key){
      const previous=select.value;
      select.dataset.options=key;
      select.replaceChildren(...options.map(([seat,name,locked])=>{
        const option=new Option(name,seat);
        option.disabled=locked;
        return option;
      }));
      if(options.some(([seat,,locked])=>String(seat)===previous&&!locked)) select.value=previous;
    }
    el('inspect-door').disabled=busy||door.busy||now<door.nextAt||!select.value||select.selectedOptions[0]?.disabled;
  }
  const scorePanel=el('inspection-scores');
  scorePanel.hidden=!room.inspectionScores||!!(door&&!match.ended);
  if(!scorePanel.hidden){
    const items=roster.filter(p=>room.inspectionScores[p.seat]).map(p=>{
      const score=room.inspectionScores[p.seat];
      const rate=(hits,total)=>total?Math.round(100*hits/total)+'%':'—';
      return {text:label(p.seat)+' · Catches '+rate(score.catches,score.checks)+' · Completions '+rate(score.completions,score.rounds)};
    });
    const key=JSON.stringify(items);
    if(scorePanel.dataset.content!==key){
      scorePanel.dataset.content=key;
      sectionList(scorePanel,'Role scores',items);
    }
  }
  const party=room.party;
  el('party').hidden=!party;
  if(party){
    const heading='Round '+party.round+'/'+party.schedule.length+' · '+modeNames[match.partyBottle??match.mode];
    const scores=roster.filter(p=>Object.hasOwn(party.points,p.seat))
      .sort((a,b)=>party.points[b.seat]-party.points[a.seat]);
    const items=scores.map(p=>({text:label(p.seat)+' · '+party.points[p.seat]+' pts'}));
    const panel=el('party');
    const key=JSON.stringify([heading,items]);
    if(panel.dataset.content!==key){
      panel.dataset.content=key;
      sectionList(panel,heading,items);
    }
  }
  const partyBottle=match?.partyBottle;
  el('bottle').hidden=!bottle&&!partyBottle;
  el('bottle-goal').hidden=!!partyBottle;
  if(partyBottle){
    const rules=partyBottle==='bottle-roulette'?' · '+modeNames[match.mode]:'';
    el('bottle-pair').textContent=modeNames[partyBottle]+rules+' · '+match.seats.map(label).join(' vs ');
  }else if(bottle){
    el('bottle-target').textContent=bottle.target;
    const format=BOTTLE_VARIANTS[bottle.variant??'balanced'].name;
    const pairing=match?.relay?match.relay.map(team=>team.seats.map(label).join(' & ')).join(' vs ')
      :match?.seats.map(label).join(' vs ');
    const roundMode=bottle.variant==='roulette'?' · '+modeNames[match.mode]:'';
    el('bottle-pair').textContent=format+' · Round '+bottle.round+roundMode+' · '+(pairing||'Waiting for the spin');
  }
  el('bottle').classList.toggle('spinning',!!(bottle||partyBottle)&&!!playing&&Date.now()+difference<match.start);

  const bracketKey=JSON.stringify([room.seat,bracket]);
  if(bracketKey!==bracketMarkup){
    bracketMarkup=bracketKey;
    el('bracket').hidden=!bracket;
    if(bracket) sectionList(el('bracket'),'Tournament bracket',bracket.rounds.flatMap((pairs,r)=>pairs.map((p,i)=>{
      const pairName=p.seats.filter(seat=>seat!==null).map(label).join(' vs ')||'Awaiting players';
      const suffix=p.state==='complete'?(p.winner==null?' · Closed':p.seats.includes(null)?' · Bye':' · '+label(p.winner)+' advanced')
        :p.state==='playing'?' · Live':p.replays?' · Replay':'';
      return {text:'Round '+(r+1)+' · '+pairName+suffix,style:bracket.current?.round===r&&bracket.current.index===i?'current':''};
    })));
  }
  const results=match?.ended?match.placements:null;
  const resultKey=JSON.stringify([room.seat,results,match?.biscuit]);
  if(resultKey!==resultsMarkup){
    resultsMarkup=resultKey;
    el('placements').hidden=!results?.length;
    if(results?.length) sectionList(el('placements'),'Round results',results.map(p=>{
      const biscuit=match.biscuit?.includes(p.seat);
      const score=p.metricMs!=null?(p.metricMs/1000).toFixed(1)+(room.mode==='tease'?'s at 7/8':'s survived')
        :p.finishMs==null?p.stage+'/8':(p.finishMs/1000).toFixed(1)+'s';
      return {text:'#'+p.rank+' '+label(p.seat)+' · '+score+(biscuit?' · Biscuit badge':''),style:biscuit?'biscuit':''};
    }));
  }
}

const FLAME_PIXELS=[
  '......1......','......11.....','...1..121....','...11.121.1..',
  '..121.12211..','..122122211..','.12222222111.','.12223322211.',
  '1122333322111','1223343322211','112233332211.','..11222211...'
];
const FLAME_COLORS=['','#c46c71','#e58945','#edf171','#fff3cf'];

function paintFlame(origin, frame) {
  const flames=[{x:origin.x,y:origin.y}];
  // The shaft occupies character columns 14–21 and meets the floor at row 22.
  // Look at each band of the cylinder so the flames follow its visible width.
  const bands=Math.ceil((172-origin.y)/14);
  for(let band=1;band<=bands;band++){
    const y=Math.round(origin.y+(172-origin.y)*band/bands);
    let left=176,right=111;
    for(let row=y-3;row<=y+3;row++){
      for(let x=112;x<176;x++){
        const color=frame[row*WIDTH+x];
        if(color===2||color===10){
          left=Math.min(left,x);
          right=Math.max(right,x);
        }
      }
    }
    if(right-left<12){
      left=origin.x-14;
      right=origin.x+14;
    }
    const middle=(left+right)/2;
    flames.push({x:(left+middle)/2,y},{x:(middle+right)/2,y:Math.min(172,y+4)});
  }
  return (ctx,elapsed,still)=>{
    const time=elapsed/1000;
    ctx.globalAlpha=Math.max(0,Math.min(1,(1500-elapsed)/450));
    for(const [index,flame] of flames.entries()){
      if(!still&&elapsed<(flame.y-origin.y)*2.1) continue;
      for(let row=0;row<FLAME_PIXELS.length;row++){
        const sway=still?0:Math.round(Math.sin(time*16+row/3+index)*(12-row)/6);
        const y=flame.y-22+row*2;
        for(let col=0;col<FLAME_PIXELS[row].length;col++){
          const color=FLAME_COLORS[Number(FLAME_PIXELS[row][col])];
          if(!color) continue;
          ctx.fillStyle=color;
          ctx.fillRect(Math.round(flame.x)+col*2-12+sway,y,2,2);
        }
      }
    }
    ctx.fillStyle='#edf171';
    for(let i=0;i<8;i++){
      const age=(time+i*.07)%.62;
      const x=origin.x+(i-3.5)*age*17;
      const y=origin.y-8-age*(30+i%3*12);
      ctx.fillRect(Math.round(x),Math.round(y),2,2);
    }
    ctx.globalAlpha=1;
  };
}

function paintJeffCloud(origin) {
  return (ctx,elapsed,still)=>{
    const travel=still?0.55:Math.min(1,elapsed/850);
    const x=Math.round(origin.x-15+20*travel);
    const y=Math.round(origin.y-16-16*travel);
    ctx.save();
    ctx.globalAlpha=still?1:Math.max(0,Math.min(1,(1500-elapsed)/430));
    ctx.fillStyle='#7b7b7b';
    ctx.fillRect(x+2,y+7,34,11);
    ctx.fillRect(x-4,y+19,5,4);
    ctx.fillStyle='#fff';
    ctx.fillRect(x,y+5,34,10);
    ctx.fillRect(x+5,y+2,24,15);
    ctx.fillRect(x+11,y,13,18);
    ctx.fillRect(x-1,y+16,5,4);
    ctx.fillStyle='#2e2c9b';
    ctx.font='bold 8px monospace';
    ctx.textAlign='center';
    ctx.textBaseline='middle';
    ctx.fillText('Jeff',x+17,y+10);
    ctx.restore();
  };
}

function paintRetroOverheat(tip, frame) {
  const flame=paintFlame(tip,frame);
  const roll=Math.random();
  const cameo=roll<0.08?'dragon':roll<0.2?'email':null;
  if(!cameo) return {paint:flame,duration:1500};
  return {
    duration:2400,
    paint(ctx,elapsed,still){
      flame(ctx,elapsed,still);
      if(!still&&elapsed<950) return;
      const age=still?1:Math.min(1,(elapsed-950)/800);
      const x=Math.round(tip.x+age*25);
      const y=Math.max(5,Math.round(tip.y-18-age*20));
      ctx.save();
      if(cameo==='dragon'){
        ctx.fillStyle='#a9ff9f';
        ctx.fillRect(x-6,y+8,20,7);
        ctx.fillRect(x+9,y+3,10,8);
        ctx.fillRect(x+15,y+7,8,4);
        ctx.fillRect(x-11,y+5,6,4);
        ctx.fillStyle='#56ac4d';
        ctx.fillRect(x,y,6,9);
        ctx.fillRect(x+2,y+14,3,4);
        ctx.fillRect(x+9,y+14,3,4);
        ctx.fillStyle='#edf171';
        ctx.fillRect(x+24,y+8,5,3);
        ctx.fillStyle='#e58945';
        ctx.fillRect(x+29,y+7,4,3);
      }else{
        ctx.fillStyle='#b2b2b2';
        ctx.fillRect(x,y,85,30);
        ctx.fillRect(x+33,y+30,19,4);
        ctx.fillStyle='#000';
        ctx.fillRect(x+3,y+3,79,24);
        ctx.fillStyle='#a9ff9f';
        ctx.font='bold 7px monospace';
        ctx.textBaseline='middle';
        ctx.fillText('SUBJECT: TOO FAST',x+6,y+14);
        ctx.fillStyle='#edf171';
        ctx.fillRect(x-17,y+8,13,9);
        ctx.fillStyle='#8e5029';
        ctx.fillRect(x-15,y+10,9,2);
        ctx.fillRect(x-11,y+12,2,2);
      }
      ctx.restore();
    }
  };
}

function paintBadgers(ctx,elapsed,still) {
  const phase=still?0:Math.floor(elapsed/95);
  for(let i=0;i<3;i++){
    const x=105+i*29;
    const y=181-((phase+i)%2)*3;
    ctx.fillStyle='#7b7b7b';
    ctx.fillRect(x,y,19,9);
    ctx.fillStyle='#fff';
    ctx.fillRect(x+11,y-3,11,8);
    ctx.fillStyle='#111';
    ctx.fillRect(x+14,y-4,3,11);
    ctx.fillRect(x+20,y+3,4,3);
    ctx.fillRect(x+3,y+8,3,4);
    ctx.fillRect(x+14,y+8,3,4);
  }
  ctx.fillStyle='#fff3cf';
  ctx.fillRect(198,180,5,12);
  ctx.fillStyle='#c46c71';
  ctx.fillRect(194,173,13,7);
  ctx.fillStyle='#fff';
  ctx.fillRect(197,174,2,2);
  ctx.fillRect(203,177,2,2);
}

function paintConstruction(ctx,elapsed,still) {
  ctx.save();
  ctx.fillStyle='#edf171';
  ctx.fillRect(79,80,162,29);
  ctx.fillStyle='#111';
  for(let x=80;x<240;x+=12) {
    ctx.fillRect(x,81,6,3);
    ctx.fillRect(x+3,105,6,3);
  }
  ctx.font='bold 8px monospace';
  ctx.textAlign='center';
  ctx.fillText('LOBBY UNDER CONSTRUCTION',160,98);
  const raised=still||Math.floor(elapsed/280)%2===0;
  ctx.fillRect(225,88,4,4);
  ctx.fillRect(225,93,4,8);
  ctx.fillRect(222,99,9,2);
  ctx.fillRect(230,raised?90:95,2,7);
  ctx.fillRect(231,raised?89:101,5,2);
  ctx.restore();
}

let extrasRoom, inviteAt, showConstruction, checkedDraw, drawStreak=0, badgerRound;
let checkedWarning, zoomAt, overlayVisible=false;

function drawRoundExtras(now,p,roundKey) {
  if(extrasRoom!==room?.code){
    extrasRoom=room?.code;
    inviteAt=now;
    showConstruction=!!room&&Math.random()<0.12;
    checkedDraw=null;
    drawStreak=0;
    badgerRound=null;
  }
  const relay=room?.match?.relay;
  const won=relay ? room.match.ended&&relay[room.match.winningTeam]?.seats.includes(room.seat)
    :room?.party ? room.party.champions?.includes(room.seat)
    :room?.elimination ? room.elimination.champion===room.seat
    :room ? room.match?.ended&&((room.match.circle||room.match.rhythm)?room.match.seats.includes(room.seat)&&p.result==='complete':room.match.winner===room.seat)
    : local?.result==='complete';
  const played=!room||room.match?.seats?.includes(room.seat);
  if(room?.match?.ended&&checkedDraw!==roundKey){
    checkedDraw=roundKey;
    drawStreak=!relay&&!room.party&&!room.elimination&&!room.match.circle&&!room.match.rhythm&&room.match.winner==null?drawStreak+1:0;
    if(drawStreak&&drawStreak%3===0) badgerRound=roundKey;
  }

  const overheated=played&&p.result==='too-fast';
  const lowTimeout=played&&p.result==='timeout'&&p.stage<=2;
  const effect=won?'win':badgerRound===roundKey?'badger':overheated?'too-fast':lowTimeout?'jeff':null;
  const effectKey=roundKey+':'+effect;
  if(sceneFrame&&effect&&lastEffect!==effectKey){
    lastEffect=effectKey;
    const tip=cylinderTip(sceneFrame);
    const clip=effect==='too-fast'?paintRetroOverheat(tip,sceneFrame):{
      duration:1500,
      paint:won?createConfetti(tip):effect==='badger'?paintBadgers:paintJeffCloud(tip)
    };
    roundEffect={...clip,roundKey,start:now};
  }
  if(roundEffect&&(roundEffect.roundKey!==roundKey||
      now-roundEffect.start>=(reducedMotion.matches?750:roundEffect.duration))) roundEffect=null;

  if(played&&p.warning&&!p.result&&checkedWarning!==roundKey){
    checkedWarning=roundKey;
    zoomAt=Math.random()<0.1?now:-Infinity;
  }
  const zoom=played&&!p.result&&!roundEffect&&!reducedMotion.matches&&checkedWarning===roundKey&&now-zoomAt<480;
  const elapsed=now-inviteAt;
  const construction=showConstruction&&!room?.match&&elapsed>=5000&&elapsed<8200;
  if(overlayVisible||roundEffect||zoom||construction) confettiContext.clearRect(0,0,WIDTH,HEIGHT);
  overlayVisible=!!(roundEffect||zoom||construction);
  if(roundEffect) roundEffect.paint(confettiContext,reducedMotion.matches?210:now-roundEffect.start,reducedMotion.matches);
  else if(zoom){
    confettiContext.imageSmoothingEnabled=false;
    confettiContext.drawImage(canvas,0,0,76,82,0,0,WIDTH,HEIGHT);
  }else if(construction) paintConstruction(confettiContext,elapsed,reducedMotion.matches);
}

function render(now) {
  let p=local||newPlayer(), elapsed=0, status='Start a solo round or invite a friend.', controlsActive=true;
  const soloDuration=doorWatch?DOOR_ROUND:SOLO_ROUND;
  if(room) {
    const roster=room.players.filter(player=>!player.left);
    const yours=roster.find(item=>item.seat===room.seat);
    const {match,bracket,bottle}=room;
    const isContestant=match && (match.seats?.includes(room.seat) || !match.seats);
    const pair=bracket?.current&&bracket.rounds[bracket.current.round][bracket.current.index];
    const spectator=match&&!isContestant;
    const viewed=spectator?room.players.find(player=>player.seat===match.seats[0]):yours;
    const circle=match?.circle;
    const rhythm=match?.rhythm;
    const team=match?.relay?.find(team=>team.seats.includes(room.seat))||match?.relay?.[0];
    p=team?.game||circle?.game||rhythm?.game||viewed?.game||newPlayer();
    controlsActive=!!(match&&!match.ended&&isContestant&&!p.result&&(!circle||circle.turn===room.seat)&&(!team||team.turn===room.seat&&match.tick>=team.untilTick));
    if(match?.inspection) {
      const door=match.inspection;
      elapsed=match.ended?match.tick*(match.stepMs??100):Date.now()+difference-match.start;
      const visit=door.visit;
      if(match.ended) status=p.result==='caught'?resultText.caught:'Round ended. See the role scores.';
      else if(elapsed<0) status='Round starts in '+Math.max(1,Math.ceil(-elapsed/1000))+'. Inspector: '+label(door.inspector)+'.';
      else if(door.inspector===room.seat) status='Choose a door to inspect.';
      else if(p.result) status=resultText[p.result]+' Waiting for the round to end.';
      else if(visit&&Date.now()+difference<visit.opens) status='Footsteps! Release both controls.';
      else if(visit) status='Door open. Stay still until it closes.';
      else status='Reach 8/8. Watch for footsteps.';
    }else if(team) {
      const teamNumber=match.relay.indexOf(team)+1;
      elapsed=match.ended?match.tick*(match.stepMs??100):Date.now()+difference-match.start;
      if(match.ended) {
        status=match.winningTeam==null?'Relay draw.':'Team '+(match.winningTeam+1)+' wins the relay.';
        if(bottle?.champions?.length) status=bottle.champions.map(label).join(' & ')+' won Double Trouble.';
        else if(bottle) status+=' The host can spin again.';
      }
      else if(elapsed<0) status='Relay starts in '+Math.max(1,Math.ceil(-elapsed/1000));
      else if(p.result) status=(resultText[p.result]||'Team out.')+' Waiting for the other team.';
      else status='Team '+teamNumber+' · '+(team.turn===room.seat
        ? match.tick<team.untilTick?'Get ready to take over.':'Your turn.'
        : label(team.turn)+' is taking a turn.');
    }else if(match?.ended&&room.party) {
      const party=room.party;
      status=party.cancelled?'The championship ended after players left.'
        :party.ended?party.champions.map(label).join(' & ')+' won the championship.'
        :'Next round: '+modeNames[party.schedule[party.round]]+'. Ready up to continue.';
    }else if(match?.ended&&room.elimination) {
      const series=room.elimination;
      status=series.ended ? label(series.champion)+' wins the series.'
        : match.eliminated==null ? 'Simultaneous finish. Replay the round.'
        : label(match.eliminated)+' is out. Remaining players can ready up.';
    }else if(circle) {
      elapsed=match.ended?match.tick*(match.stepMs??100):Date.now()+difference-match.start;
      if(match.ended) status=p.result==='complete'?'Everyone wins! The circle reached 8/8.':resultText[p.result];
      else if(elapsed<0) status='Shared round starts in '+Math.max(1,Math.ceil(-elapsed/1000));
      else if(circle.turn===room.seat) status=match.tick<circle.untilTick
        ?'Your turn. Get ready to take over.' : 'Your turn. Gain a stage to pass control.';
      else status='Watching '+label(circle.turn)+' take their turn.';
    }else if(rhythm) {
      elapsed=match.ended?match.tick*(match.stepMs??100):Date.now()+difference-match.start;
      const accuracy=rhythm.attempts?Math.floor(100*rhythm.hits/rhythm.attempts):0;
      if(match.ended) status=(p.result==='complete'?'Team wins!':resultText[p.result])+' · '+accuracy+'% accuracy.';
      else if(elapsed<0) status='Shared round starts in '+Math.max(1,Math.ceil(-elapsed/1000));
      else status='Move together · '+accuracy+'% accuracy · Aim for 75% and 8/8.';
    }else if(bottle?.champion!=null) {
      status=bottle.champion===room.seat?'You won Spin the Bottle!':label(bottle.champion)+' won Spin the Bottle.';
    }else if(bottle&&match?.ended) {
      const chooser=grudgeChooser(bottle,roster);
      status=(match.winner==null?'Draw.':label(match.winner)+' scored a point.')
        +(chooser?' '+label(chooser.seat)+' chooses the next opponent.':' The host can spin again.');
    }else if(bracket?.ended) {
      status=bracket.champion==null?'Tournament ended.':bracket.champion===room.seat?'You won the tournament!':label(bracket.champion)+' won the tournament.';
    }else if(pair&&match?.ended) {
      status=(pair.replays?'Draw. Replay this pairing. ':'Next match. ')+pair.seats.map(label).join(' vs ')+'.';
    }else if(match) {
      elapsed=match.ended?match.tick*(match.stepMs??100):Date.now()+difference-match.start;
      if(match.ended) status=(match.winner===null?'Draw.':match.winner===room.seat?'You won.':label(match.winner)+' won.')+' '+(resultText[p.result]||'');
      else if(elapsed<0) status=(bottle||match.partyBottle?'Bottle picked '+match.seats.map(label).join(' vs ')+'. ':'')+
        'Round starts in '+Math.max(1,Math.ceil(-elapsed/1000));
      else if(spectator) status='Watching '+label(viewed?.seat??match.seats[0])+' · '+match.seats.map(label).join(' vs ');
      else if(p.result) status=(resultText[p.result]||'Round complete.')+' Waiting for the round to end.';
      else status=match.arcade?.phase?'Timing rule: '+match.arcade.phase:'Round in progress.';
    }else status=roster.length<room.limits.min?'Waiting for more players to join.'
      :room.mode==='rhythm'?'Ready up. Move in the same direction together to grow one cylinder.'
      :room.mode==='circle'?'Ready up. Each growth step passes control to the next player.':'Ready up to play.';
    renderRoom(match,bracket,roster,yours);
  }else if(local) {
    const input=direction();
    if(guided&&!guideStarted&&input) {
      soloFrom=now;
      guideStarted=true;
    }
    elapsed=guided&&!guideStarted?0:now-soloFrom;
    if(elapsed>=0&&!p.result){
      const until=guided?tickCount(elapsed):Math.min(tickCount(soloDuration),tickCount(elapsed));
      if(guided&&until-soloTick>120) soloTick=until-120;
      if(guided&&input) practiceDirection=input;
      while(soloTick<until&&!p.result){
        if(doorWatch) stepDoorWatch(doorWatch,p,input);
        else step(p,input);
        soloTick++;
      }
      if(!guided&&soloTick===tickCount(soloDuration)&&!p.result)p.result='timeout';
    }
    if(p.result) elapsed=soloTick*STEP;
    status=p.result?resultText[p.result]:elapsed<0?'Round starts in '+Math.ceil(-elapsed/1000)
      :guided?'Practise the rhythm at your own pace.'
      :doorWatch?'Reach 8/8. Stay still when the door opens.':'Classic round in progress.';
  }
  const duration=(room?(room.match?.duration??ROUND):soloDuration)/1000;
  const left=Math.max(0,Math.ceil(duration-Math.max(0,elapsed)/1000));
  const coaching=!room&&guided;
  const cue=coaching&&!p.result?practiceCue(p,direction(),practiceDirection):null;
  el('practice-guide').hidden=!coaching;
  if(coaching){
    const hint=cue?.text||'Select Restart guide to try again.';
    if(el('practice-cue').textContent!==hint) el('practice-cue').textContent=hint;
    el('practice-charge').value=p.charge;
  }
  const watchingDoor=!room&&!!doorWatch;
  el('door-guide').hidden=!watchingDoor;
  if(watchingDoor){
    const cue=p.result?resultText[p.result]:elapsed<0?'Watch the footsteps. Release the controls before the door opens.':doorCue(doorWatch);
    const callout=el('door-cue');
    if(callout.textContent!==cue) callout.textContent=cue;
    el('door-distance').value=doorWatch.distance;
  }
  const liveRules=room?.match&&!room.match.ended?ARCADE_MODES[room.match.mode]:null;
  const inspecting=room?.match?.inspection?.inspector===room?.seat&&!!room?.match?.inspection&&!room.match.ended;
  const hideClock=!!liveRules?.hideClock, hideProgress=!!liveRules?.hideProgress||inspecting;
  el('clock').hidden=hideClock;
  el('progress-panel').hidden=hideProgress;
  canvas.closest('.screen').classList.toggle('blind',hideProgress);
  el('clock').textContent=coaching?'Untimed':String(Math.floor(left/60)).padStart(2,'0')+':'+String(left%60).padStart(2,'0');
  if(el('status').textContent!==status)el('status').textContent=status;
  el('warning').textContent=p.warning?'PAUSE':'Steady';
  el('stage').textContent=p.stage+'/8';
  el('mode').textContent=room?modeNames[room.mode].toUpperCase():coaching?'GUIDED PRACTICE':watchingDoor?"MUM’S COMING!":'CLASSIC SOLO';
  el('up').disabled=!controlsActive;
  el('down').disabled=!controlsActive;
  el('lobby').hidden=!!room;el('room').hidden=!room;el('solo').hidden=!!room;
  el('solo').textContent=local&&!coaching&&!watchingDoor?'Restart solo':'Classic solo';
  el('guided').hidden=!!room;
  el('door-solo').hidden=!!room;
  el('door-solo').textContent=watchingDoor?'Restart Mum’s Coming':'Mum’s Coming!';
  el('guided').textContent=coaching?'Restart guide':'Guided practice';
  el('up').classList.toggle('suggested',cue?.key===-1);
  el('down').classList.toggle('suggested',cue?.key===1);
  canvas.closest('.screen').classList.toggle('danger',p.warning);
  el('up').classList.toggle('held',direction()===-1);
  el('down').classList.toggle('held',direction()===1);
  bars.forEach((bar,i)=>bar.classList.toggle('filled',i<p.stage));
  const roundKey=room?.match ? room.code+':'+room.match.start : soloFrom;
  const expired=coaching?0:clockMarks(elapsed,duration*1000);
  const cylinderColour=p.warning?CYLINDER_COLOURS.original:CYLINDER_COLOURS[colourPicker.value];
  const key=[roundKey,p.position,p.stage,p.warning,p.exertion>=15,expired,hideClock,hideProgress,cylinderColour].join(':');
  if(display&&key!==painted){
    sceneFrame=display({...p,expired,hideClock,hideProgress},roundKey);
    ctx.putImageData(new ImageData(rgba(sceneFrame,cylinderColour),WIDTH,HEIGHT),0,0);
    painted=key;
  }
  if(!coaching&&spuffRound!==roundKey&&isLastSecondWin(p,duration*1000,soloTick,room)){
    spuffRound=roundKey;
    playSpuff();
  }
  drawRoundExtras(now,p,roundKey);
  if(musicOn&&sound?.state==='running'&&tune.length&&elapsed>=0&&!p.result&&(local||room?.match&&!room.match.ended)&&now>=musicAt){
    const [pitch,duration]=tune[melody++%tune.length];
    const note=sound.createOscillator(), gain=sound.createGain(), start=sound.currentTime;
    note.type='square';note.frequency.value=261.63*2**(pitch/12);
    gain.gain.setValueAtTime(.028,start);gain.gain.exponentialRampToValueAtTime(.001,start+.06);
    note.connect(gain).connect(sound.destination);note.start(start);note.stop(start+.065);
    musicAt=now+duration;
  }
  if(room&&!inFlight&&now-lastSync>(controlsActive?175:650))sync();
  requestAnimationFrame(render);
}
const invited=new URL(location.href).searchParams.get('room');
if(invited&&/^[a-fA-F0-9]{20}$/.test(invited)){
  el('code').value=invited.toUpperCase();
  notice('Room link ready. Select Join to enter.');
}
requestAnimationFrame(render);
