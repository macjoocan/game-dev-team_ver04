import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
const root='samples/afterlight-scene';const files=[];
function walk(p){for(const n of fs.readdirSync(p).sort()){const f=path.join(p,n),s=fs.statSync(f);if(s.isDirectory())walk(f);else files.push({path:f.split(path.sep).join('/'),bytes:s.size,sha256:crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')});}}
walk(root);const report={id:'afterlight-resources-2026-11-17',sceneVersion:4,status:'review',fileCount:files.length,totalBytes:files.reduce((s,f)=>s+f.bytes,0),sourceImages:6,heroFrames:24,npcFrames:8,scope:'GPT source art, runtime assets and code, previews, raw QA logs and reports. Reference game extraction images are not included.',files};
fs.writeFileSync('docs/art/afterlight-resources-2026-11-17.json',JSON.stringify(report,null,2));console.log(JSON.stringify({files:report.fileCount,totalBytes:report.totalBytes}));
