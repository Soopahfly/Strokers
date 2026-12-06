import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
const publicOrigin = process.env.PUBLIC_ORIGIN ? parsePublicOrigin(process.env.PUBLIC_ORIGIN) : null;

function parsePublicOrigin(value) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
    throw new Error('PUBLIC_ORIGIN must be an HTTP(S) origin with no path, query, or credentials.');
  }
  return url.origin;
}

const {default:worker}=await import('./dist/server/index.js');
const sqlite=new DatabaseSync(process.env.STROKES_DB||':memory:');
sqlite.exec(await readFile('drizzle/0000_rooms.sql','utf8'));
const DB={
  prepare(sql) {
    const query=sqlite.prepare(sql);
    return {bind(...params){return {
      first:async()=>query.get(...params),
      run:async()=>({meta:{changes:query.run(...params).changes}})
    };}};
  }
};
const args=process.argv.slice(2);
const offset=args.indexOf('--port');
const port=Number(process.env.PORT|| (offset<0?3000:args[offset+1]));
createServer(async(req,res)=>{
  try {
    if (!req.url?.startsWith('/') || req.url.startsWith('//') || req.url.includes('\\')) {
      res.writeHead(400).end('Invalid request target');
      return;
    }
    const origin = publicOrigin ?? 'http://'+req.headers.host;
    const request=new Request(new URL(req.url,origin),{method:req.method,headers:req.headers,
      ...(!['GET','HEAD'].includes(req.method)?{body:Readable.toWeb(req),duplex:'half'}:{})});
    const result=await worker.fetch(request,{DB, spuffTestButton:process.env.STROKES_COMPOSE_PROJECT==='strokers-room-test'});
    res.writeHead(result.status,Object.fromEntries(result.headers));
    if(result.body) Readable.fromWeb(result.body).pipe(res);else res.end();
  }catch(error){
    res.writeHead(500);res.end('Server error');console.error(error.message);
  }
}).listen(port,'0.0.0.0',()=>console.log('Strokes listening on '+port));
