import {mkdir,readFile,writeFile,copyFile,cp} from 'node:fs/promises';
import {join} from 'node:path';
const dist=process.argv[2]||'dist';
await Promise.all(['server','.openai','drizzle'].map(path=>mkdir(join(dist,path),{recursive:true})));
const files={};
for(const [path,type] of [
  ['public/index.html','text/html; charset=utf-8'],
  ['public/style.css','text/css; charset=utf-8'],
  ['public/app.mjs','text/javascript; charset=utf-8'],
  ['game.mjs','text/javascript; charset=utf-8'],
  ['public/tune.json','application/json'],
  ['public/c64-scene.bin','application/octet-stream'],
  ['public/c64-title.bin','application/octet-stream'],
  ['public/c64-video.mjs','text/javascript; charset=utf-8']
]) {
  const binary=path.endsWith('.bin');
  const key=path.endsWith('index.html')?'/':'/'+path.split('/').at(-1);
  files[key]={type,binary,body:(await readFile(path)).toString(binary?'base64':'utf8')};
}
const game=await readFile('game.mjs','utf8');
const tournament=await readFile('tournament.mjs','utf8');
const rooms=(await readFile('rooms.mjs','utf8')).replace(/^import .*\n/gm,'');
await writeFile(join(dist,'server/index.js'),[game,tournament,rooms].map(source=>source.replaceAll('export ','')).join('\n')+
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
  if (!asset) return new Response('Not found',{status:404});
  const body = asset.binary ? Uint8Array.from(atob(asset.body), v => v.charCodeAt(0)) : asset.body;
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
