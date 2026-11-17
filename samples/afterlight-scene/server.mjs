import http from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(fileURLToPath(import.meta.url));
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.mjs':'application/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.webp':'image/webp','.gif':'image/gif'};
const port=Number(process.env.AFTERLIGHT_PORT||4188);
http.createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost');let rel=decodeURIComponent(u.pathname);if(rel.endsWith('/'))rel+='index.html';const p=path.resolve(root,'.'+rel);if(!p.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}const s=await stat(p);if(!s.isFile())throw Error();res.writeHead(200,{'Content-Type':types[path.extname(p)]||'application/octet-stream','Cache-Control':'no-store'});res.end(await readFile(p));}catch{res.writeHead(404);res.end('Not found');}}).listen(port,'127.0.0.1',()=>console.log(`AFTERLIGHT http://127.0.0.1:${port}`));
