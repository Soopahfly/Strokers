import {STEP,ROUND,newPlayer,step} from '/game.mjs';
const el = id => document.getElementById(id);
const canvas=el('scene'), ctx=canvas.getContext('2d');
const colors=[[0,0,0],[0,0,255],[255,0,0],[255,0,255],[0,255,0],[0,255,255],[255,255,0],[255,255,255]];
const frames=[], cylinders=[];
let artReady=false, painted='', room=null, token=null, local=null, soloFrom=0, soloTick=0, difference=0;
let sound=null, musicOn=false, melody=0, musicAt=0;
let tune=[];
fetch('/tune.json').then(r=>r.json()).then(data=>{tune=data;}).catch(()=>{});
const held=new Set();
let touch=0, inFlight=false, pending=false, lastSync=0, failures=0, session=0, busy=false;
const bars=Array.from({length:8},()=>el('segments').appendChild(document.createElement('i')));
const notice = text=>{el('notice').textContent=text;el('notice').hidden=!text;};
const direction=()=>touch || Number(held.has('a'))-Number(held.has('q'));

function bitmap(data,base,w,h) {
  const image=new ImageData(w,h);
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    const addr=base+y*(w/8)+(x>>3);
    const attr=data[base+w*h/8+(y>>3)*(w/8)+(x>>3)];
    const on=data[addr]&(128>>(x&7));
    const color=colors[on?attr&7:(attr>>3)&7];
    const bright=attr&64?1:0.8;
    const i=(x+y*w)*4;
    for(let c=0;c<3;c++) image.data[i+c]=color[c]*bright;
    image.data[i+3]=255;
  }
  return image;
}
fetch('/scene.bin').then(r=>{
  if (!r.ok) throw new Error('Artwork unavailable.');
  return r.arrayBuffer();
}).then(buffer=>{
  const data=new Uint8Array(buffer);
  for(let i=0;i<5;i++) frames.push(bitmap(data,1728+i*3060,160,136));
  for(let i=0;i<9;i++) cylinders.push(bitmap(data,19188+i*486,48,72));
  artReady=true;
}).catch(error=>notice(error.message));

async function api(action,data={}) {
  const response=await fetch('/api/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const payload=await response.json();
  if (!response.ok) throw new Error(payload.error||'The room service is unavailable.');
  return payload;
}
function accept(value) {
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
    if(generation===session){accept(value);notice('');}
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
  if(!['q','a'].includes(key))return;
  if(name==='keydown' && (event.target.closest('input,textarea')||event.ctrlKey||event.metaKey||event.altKey))return;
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
el('create').onclick=()=>joinRoom('create');
el('join').onsubmit=event=>{
  event.preventDefault();
  const code=el('code').value.trim().toUpperCase();
  const saved=sessionStorage.getItem('strokes-room');
  let previous;
  try{previous=JSON.parse(saved);}catch{}
  joinRoom('join',{code,token:previous?.code===code?previous.token:null});
};
el('ready').onclick=async()=>{
  if (!room||busy) return;
  busy=true;
  try{accept(await api('ready',{code:room.code,token}));notice('');}
  catch(e){notice(e.message);}
  finally{busy=false;}
};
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
  try{await navigator.clipboard.writeText(link.href);notice('Invite link copied.');}
  catch{notice('Share this room code: '+room.code);}
};
el('solo').onclick=()=>{
  local=newPlayer();soloFrom=performance.now()+3000;soloTick=0;held.clear();touch=0;
};
el('sound').onclick=async()=>{
  try{
    sound??=new AudioContext();
    await sound.resume();
    musicOn=!musicOn;
    el('sound').ariaPressed=String(musicOn);
    el('sound').textContent=musicOn?'Sound on':'Sound off';
  }catch{notice('Audio is unavailable in this browser.');}
};
const resultText={
  complete:'Full progress!',
  'too-fast':'Too fast. Pause when the warning turns red.',
  timeout:'Time up.',
  'opponent-finished':'Your opponent finished first.'
};
let playerMarkup='';
function render(now) {
  let p=local||newPlayer(), elapsed=0, status='Start a practice round or invite a friend.';
  if(room) {
    const yours=room.players.find(item=>item.seat===room.seat);
    p=yours?.game||newPlayer();
    const match=room.match;
    if(match) {
      elapsed=Date.now()+difference-match.start;
      if(match.ended) status=(match.winner===null?'Draw.':match.winner===room.seat?'You won.':'Your opponent won.')+' '+(resultText[p.result]||'');
      else status=elapsed<0?'Round starts in '+Math.max(1,Math.ceil(-elapsed/1000)):p.result?resultText[p.result]+' Waiting for the other player.':'Round in progress.';
    }else status=room.players.length<2?'Waiting for your opponent to join.':'Both players must ready up.';
    const markup=room.players.map(player=>[player.seat,player.online,player.ready,player.game.stage].join(':')).join('|');
    if(markup!==playerMarkup){
      playerMarkup=markup;
      el('players').replaceChildren(...room.players.map(player=>{
        const row=document.createElement('div');
        row.className='player';
        const name=document.createElement('strong');
        name.textContent=player.seat===room.seat?'You':'Opponent';
        const value=document.createElement('span');
        value.textContent=player.online?(player.ready?'Ready · ':'')+player.game.stage+'/8':'Disconnected';
        row.append(name,value);return row;
      }));
    }
    el('room-code').textContent=room.code;
    el('ready').disabled=room.players.length<2||!!(match&&!match.ended)||!!yours?.ready;
    el('ready').textContent=yours?.ready?'Ready':match?.ended?'Ready for rematch':'Ready up';
  }else if(local) {
    elapsed=now-soloFrom;
    if(elapsed>=0&&!p.result){
      const until=Math.min(ROUND/STEP,Math.floor(elapsed/STEP));
      while(soloTick<until&&!p.result){step(p,direction());soloTick++;}
      if(soloTick===ROUND/STEP&&!p.result)p.result='timeout';
    }
    if(p.result) elapsed=soloTick*STEP;
    status=p.result?resultText[p.result]:elapsed<0?'Round starts in '+Math.ceil(-elapsed/1000):'Practice round in progress.';
  }
  const left=Math.max(0,Math.ceil((ROUND-Math.max(0,elapsed))/1000));
  el('clock').textContent=String(Math.floor(left/60)).padStart(2,'0')+':'+String(left%60).padStart(2,'0');
  if(el('status').textContent!==status)el('status').textContent=status;
  el('warning').textContent=p.warning?'PAUSE':'Steady';
  el('stage').textContent=p.stage+'/8';
  el('mode').textContent=room?'HEAD TO HEAD':'SOLO PRACTICE';
  el('lobby').hidden=!!room;el('room').hidden=!room;el('solo').hidden=!!room;
  el('solo').textContent=local?'Restart practice':'Start practice';
  canvas.parentElement.classList.toggle('danger',p.warning);
  el('up').classList.toggle('held',direction()===-1);
  el('down').classList.toggle('held',direction()===1);
  bars.forEach((bar,i)=>bar.classList.toggle('filled',i<p.stage));
  const key=p.position+':'+p.stage;
  if(artReady&&key!==painted){ctx.putImageData(frames[p.position],0,0);ctx.putImageData(cylinders[p.stage],64,0);painted=key;}
  if(musicOn&&tune.length&&elapsed>=0&&!p.result&&(local||room?.match&&!room.match.ended)&&now>=musicAt){
    const [pitch,duration]=tune[melody++%tune.length];
    const note=sound.createOscillator(), gain=sound.createGain(), start=sound.currentTime;
    note.type='square';note.frequency.value=261.63*2**(pitch/12);
    gain.gain.setValueAtTime(.028,start);gain.gain.exponentialRampToValueAtTime(.001,start+.06);
    note.connect(gain).connect(sound.destination);note.start(start);note.stop(start+.065);
    musicAt=now+duration;
  }
  if(room&&!inFlight&&now-lastSync>(room.match&&!room.match.ended?150:650))sync();
  requestAnimationFrame(render);
}
const invited=new URL(location.href).searchParams.get('room');
if(invited&&/^[a-fA-F0-9]{20}$/.test(invited)){
  el('code').value=invited.toUpperCase();
  notice('Room link ready. Select Join to enter.');
}
requestAnimationFrame(render);
