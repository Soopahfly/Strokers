export const WIDTH = 320;
export const HEIGHT = 200;
export const PALETTE = [
  0x000000,0xffffff,0x813338,0x75cec8,0x8e3c97,0x56ac4d,0x2e2c9b,0xedf171,
  0x8e5029,0x553800,0xc46c71,0x4a4a4a,0x7b7b7b,0xa9ff9f,0x706deb,0xb2b2b2
];
// VIC-II X/Y registers, sprite offsets and expansion flags from BASIC 1000–1050.
const SPRITES = [
  [104,153,2,1,2],[173,160,0,2,1],[174,175,0,2,1],[173,188,0,2,1],
  [174,202,0,2,1],[124,154,1,2,1],[120,171,2,1,1],[105,177,2,2,2]
];
const PAGE = WIDTH*HEIGHT;
export function videoFrame(asset,{position=1,stage=1,warning=false,seconds=90,duration=90}={}) {
  const characters=asset.slice(0,PAGE);
  // $3000 copies the next character row into columns 14–21, rows 2–19.
  // The original color RAM is fixed while screen RAM moves.
  const recolor = (y, source) => {
    const x = y * WIDTH + 112;
    for (let i = x; i < x + 64; i++) {
      characters[i] = characters[i + source * WIDTH] ? (y < 144 ? 10 : 7) : 0;
    }
  };
  for (let level = 1; level < stage; level++) {
    for (let y = 16; y < 160; y++) recolor(y, 8);
  }
  // $3036 performs the reverse copy when the charge runs out.
  if (stage === 0) {
    for (let y = 167; y >= 16; y--) recolor(y, -8);
  }
  if(warning) {
    for(let y=16;y<HEIGHT;y++) {
      const left=y<160?112:80, right=y<160?176:216;
      for(let x=left;x<right;x++) if(characters[y*WIDTH+x]) characters[y*WIDTH+x]=2;
    }
  }
  // The C64 time column fills downward as time elapses.
  const expired=Math.min(12,Math.max(0,Math.floor((duration-seconds)*12/duration)));
  for(let row=0;row<expired;row++) for(let y=88+8*row;y<96+8*row;y++){
    for(let x=288;x<296;x++) if(characters[y*WIDTH+x]) characters[y*WIDTH+x]=2;
  }

  const frame=characters.slice();
  for(let i=SPRITES.length-1;i>=0;i--){
    const [x,y,number,sx,sy]=SPRITES[i];
    for(let row=0;row<21;row++) for(let col=0;col<24;col++){
      const byte=asset[PAGE+number*63+row*3+(col>>3)];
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
export function rgba(indexes) {
  const out=new Uint8ClampedArray(indexes.length*4);
  for(let i=0;i<indexes.length;i++){
    const p=PALETTE[indexes[i]];
    const o=4*i;
    out[o]=p>>16;out[o+1]=(p>>8)&255;out[o+2]=p&255;out[o+3]=255;
  }
  return out;
}
