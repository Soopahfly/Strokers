import {mkdir,readFile,writeFile,copyFile,cp} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const dist=process.argv[2]||'dist';
await Promise.all(['server','.openai','drizzle'].map(path=>mkdir(join(dist,path),{recursive:true})));
const files={};
const scene = await readFile('public/c64-scene.bin');
const scenePath = '/c64-scene-' + createHash('sha256').update(scene).digest('hex').slice(0,16) + '.bin';
files[scenePath] = {type:'application/octet-stream',binary:true,body:scene.toString('base64')};
for(const [path,type] of [
  ['public/index.html','text/html; charset=utf-8'],
  ['public/spuff.png','image/png'],
  ['public/spuff.mp3','audio/mpeg'],
  ['public/kingy-cameo.png','image/png'],
  ['public/kingy-bubble-wank.png','image/png'],
  ['public/kingy-bubble-get-in-the-sea.png','image/png'],
  ['public/kingy-wank.mp3','audio/mpeg'],
  ['public/kingy-get-in-the-sea.mp3','audio/mpeg'],
  ['public/style.css','text/css; charset=utf-8'],
  ['public/app.mjs','text/javascript; charset=utf-8'],
  ['public/door-watch.mjs','text/javascript; charset=utf-8'],
  ['public/practice.mjs','text/javascript; charset=utf-8'],
  ['game.mjs','text/javascript; charset=utf-8'],
  ['arcade-modes.mjs','text/javascript; charset=utf-8'],
  ['public/tune.json','application/json'],
  ['public/c64-title.bin','application/octet-stream'],
  ['public/c64-video.mjs','text/javascript; charset=utf-8']
]) {
  const binary=/\.(bin|png|mp3)$/.test(path);
  const key=path.endsWith('index.html')?'/':'/'+path.split('/').at(-1);
  const body=(await readFile(path)).toString(binary?'base64':'utf8');
  files[key]={type,binary,body:key==='/app.mjs'?body.replace('/c64-scene.bin',scenePath):body};
}
const game=await readFile('game.mjs','utf8');
const arcade=await readFile('arcade-modes.mjs','utf8');
const tournament=await readFile('tournament.mjs','utf8');
const bottle=await readFile('bottle.mjs','utf8');
files['/bottle.mjs']={type:'text/javascript; charset=utf-8',binary:false,body:bottle};
const rooms=(await readFile('rooms.mjs','utf8')).replace(/^import .*\n/gm,'');
const {version} = JSON.parse(await readFile('package.json','utf8'));
const buildId = createHash('sha256').update(JSON.stringify([
  version,files,game,arcade,tournament,bottle,rooms,
  await readFile('local.mjs','utf8'),
  await readFile('drizzle/0000_rooms.sql','utf8'),
  await readFile(new URL(import.meta.url),'utf8')
])).digest('hex').slice(0,8);
files['/'].body = files['/'].body
  .replace('__STROKERS_VERSION__',`v${version} · ${buildId}`)
  .replace('/style.css',`/style.css?v=${buildId}`)
  .replace('/app.mjs',`/app.mjs?v=${buildId}`);
await writeFile(join(dist,'server/index.js'),[arcade,game,tournament,bottle,rooms].map(source=>source.replace(/^import .*\n/gm,'').replaceAll('export ','')).join('\n')+
  '\nconst files='+JSON.stringify(files)+`;
export default { async fetch(request, env) {
  const path = new URL(request.url).pathname;
  if (path.startsWith('/api/')) {
    if (!env?.DB) return Response.json({error:'The room database is unavailable.'},{status:503});
    try { return await roomApi(request, env.DB); }
    catch (error) {
      console.error('Room service:', error.message);
      return Response.json({error:'The room service is temporarily unavailable.'},{status:503});
    }
  }
  if (!['GET','HEAD'].includes(request.method)) return new Response('Method not allowed',{status:405});
  const asset = Object.hasOwn(files,path) && files[path];
  if (!asset || path.startsWith('/kingy-') && !env?.devTestControls) return new Response('Not found',{status:404});
  const body = asset.binary ? Uint8Array.from(atob(asset.body), v => v.charCodeAt(0))
    : path==='/' ? asset.body
      .replace('<!-- CAMEO_TEST_BUTTONS -->',env?.devTestControls
        ? '<button id="spuff" class="secondary" type="button">Spuff</button><button id="kingy" class="secondary" type="button">Kingy</button>' : '')
      .replace('<!-- KINGY_CAMEO -->',env?.devTestControls
        ? '<img id="kingy-cameo" src="/kingy-cameo.png" alt="" hidden><img id="kingy-phrase" alt="" hidden>' : '')
    : asset.body;
  return new Response(request.method==='HEAD'?null:body,{headers:{
    'Content-Type':asset.type,
    'Cache-Control':'no-cache',
    'X-Content-Type-Options':'nosniff',
    'Referrer-Policy':'same-origin'
  }});
}};
`);
await copyFile('.openai/hosting.json',join(dist,'.openai/hosting.json'));
await cp('drizzle',join(dist,'drizzle'),{recursive:true});
