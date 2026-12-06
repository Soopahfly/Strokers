export const WIDTH = 320;
export const HEIGHT = 200;
export const SCENE_BYTES = 1000 * 2 + 256 * 8 + 189;
export const PALETTE = [
  0x000000,0xffffff,0x813338,0x75cec8,0x8e3c97,0x56ac4d,0x2e2c9b,0xedf171,
  0x8e5029,0x553800,0xc46c71,0x4a4a4a,0x7b7b7b,0xa9ff9f,0x706deb,0xb2b2b2
];
// VIC-II register values at the start of a round in the original BASIC.
const SPRITES = [
  [104,153,2,1,2],[173,160,0,2,1],[174,175,0,2,1],[173,188,0,2,1],
  [174,202,0,2,1],[124,154,1,2,1],[120,171,2,1,1],[105,177,2,2,2]
];
const CELLS = 1000;
const CHARSET = CELLS * 2;
const SPRITE_DATA = CHARSET + 256 * 8;
// The twelve screen writes measured in BASIC line 1640 on the original PAL run.
const CLOCK_WRITES = [2560,5142,7722,10300,12984,15557,18132,20696,23249,25826,28400,30972];
export const clockMarks = (elapsed, duration) =>
  CLOCK_WRITES.filter(time=>elapsed >= time * duration / 31000).length;

// $3000 scrolls screen codes up, $3036 scrolls them down. Color RAM is separate.
function shift(screen, grows) {
  if (grows) {
    for (let row=2;row<20;row++) {
      const start=row*40+14;
      screen.copyWithin(start,start+40,start+48);
    }
  } else {
    for (let row=20;row>=2;row--) {
      const start=row*40+14;
      screen.copyWithin(start,start-40,start-32);
    }
  }
}

function paintWarning(screen, colors, warning) {
  const color = warning ? 2 : 10;
  for(let row=2;row<20;row++) colors.fill(color,row*40+14,row*40+22);
  for(let row=20;row<25;row++) colors.fill(color,row*40+15,row*40+31);
  const [eye1,eye2,mouth]=warning?[0xEC,0xFB,0xD1]:[0xFC,0xFE,0xAD];
  screen[0xA3]=eye1;
  screen[0xA5]=eye2;
  screen[0xF4]=mouth;
}

export function createDisplay(asset) {
  let screen=asset.slice(0,CELLS), stage=1, roundKey, recolored=false;
  return (game={}, key=null) => {
    const {position=1,stage:nextStage=1,warning=false,exertion=0,seconds=90,duration=90,expired,hideClock,hideProgress}=game;
    if(key!==roundKey) {
      screen=asset.slice(0,CELLS);
      stage=1;
      recolored=false;
      roundKey=key;
    }
    while(stage!==nextStage) {
      const grows=stage<nextStage;
      shift(screen,grows);
      stage+=grows?1:-1;
    }
    const chars=screen.slice();
    const colors=asset.slice(CELLS,CHARSET);
    recolored ||= warning || exertion>=15;
    if(recolored) paintWarning(chars,colors,warning);

    // BASIC line 1640 writes screen code 58 to the next cell of the clock.
    const ticks=expired??Math.min(12,Math.max(0,Math.floor((duration-seconds)*12/duration)));
    for(let i=0;i<ticks;i++) chars[476+i*40]=58;
    if(hideProgress) for(let row=2;row<10;row++) chars.fill(32,row*40+26,row*40+40);
    if(hideClock) for(let row=9;row<24;row++) chars.fill(32,row*40+35,row*40+40);
    return draw(asset,chars,colors,position);
  };
}

export const videoFrame = (asset,game) => createDisplay(asset)(game);

function draw(asset, chars, colors, position) {
  const characters=new Uint8Array(WIDTH*HEIGHT);
  for(let cell=0;cell<CELLS;cell++){
    const x=(cell%40)*8, y=Math.floor(cell/40)*8;
    const glyph=CHARSET+8*chars[cell], color=colors[cell];
    for(let row=0;row<8;row++){
      const byte=asset[glyph+row];
      for(let col=0;col<8;col++) {
        if(byte&(128>>col)) characters[(y+row)*WIDTH+x+col]=color;
      }
    }
  }
  const frame=characters.slice();
  for(let i=SPRITES.length-1;i>=0;i--){
    const [x,y,number,sx,sy]=SPRITES[i];
    for(let row=0;row<21;row++) for(let col=0;col<24;col++){
      const byte=asset[SPRITE_DATA+number*63+row*3+(col>>3)];
      if(!(byte&(128>>(col&7)))) continue;
      for(let j=0;j<sy;j++) for(let k=0;k<sx;k++){
        const u=x-24+col*sx+k, v=y-50+row*sy+j+4*(position-1);
        if(u<0||u>=WIDTH||v<0||v>=HEIGHT) continue;
        const address=v*WIDTH+u;
        if(i<6||!characters[address]) frame[address]=9;
      }
    }
  }
  return frame;
}
export const CYLINDER_COLOURS = {
  original:PALETTE[10],
  peach:0xe7ab88,
  tan:0xbe835f,
  brown:0x995d43,
  deep:0x74463b
};

export function rgba(indexes, cylinderColour=CYLINDER_COLOURS.original) {
  const out=new Uint8ClampedArray(indexes.length*4);
  const customColour=cylinderColour!==CYLINDER_COLOURS.original;
  for(let i=0;i<indexes.length;i++){
    // The cylinder ends where its shaft meets the scenery under the hand.
    const cylinder=customColour&&indexes[i]===10&&i<172*WIDTH&&i%WIDTH>=112&&i%WIDTH<176;
    const p=cylinder?cylinderColour:PALETTE[indexes[i]];
    const o=4*i;
    out[o]=p>>16;out[o+1]=(p>>8)&255;out[o+2]=p&255;out[o+3]=255;
  }
  return out;
}

// Find the uppermost cylinder pixels in its eight character columns.
export function cylinderTip(frame) {
  for (let y=0;y<HEIGHT;y++) {
    let left=176, right=-1;
    for (let x=112;x<176;x++) {
      const color=frame[y*WIDTH+x];
      if (color===10 || color===2) {
        left=Math.min(left,x);
        right=x;
      }
    }
    if (right>=left) return {x:(left+right)/2,y};
  }
  return {x:144,y:80};
}

const CONFETTI_COLORS=['#edf171','#75cec8','#a9ff9f','#c46c71','#706deb','#fff'];

export function createConfetti(origin) {
  const pieces=Array.from({length:48},(_,i)=>({
    dx:(Math.random()-.5)*200, dy:-70-Math.random()*105,
    delay:Math.random()*120, size:2+Math.floor(Math.random()*2),
    color:CONFETTI_COLORS[i%CONFETTI_COLORS.length]
  }));
  return (ctx,elapsed,staticFrame=false)=>{
    ctx.globalAlpha=staticFrame?1:Math.min(1,(1500-elapsed)/400);
    for (const piece of pieces) {
      const t=(elapsed-piece.delay)/1000;
      if (t<0) continue;
      const x=origin.x+piece.dx*t;
      const y=origin.y+piece.dy*t+126*t*t;
      ctx.fillStyle=piece.color;
      ctx.fillRect(Math.round(x),Math.round(y),piece.size,piece.size);
    }
    ctx.globalAlpha=1;
  };
}
