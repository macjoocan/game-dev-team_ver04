import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
const root='samples/afterlight-scene',hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const manifest=JSON.parse(fs.readFileSync(root+'/manifest.json','utf8'));
const checks=[...manifest.assets,...manifest.runtime].map(x=>({path:x.path,match:fs.existsSync(root+'/'+x.path)&&hash(root+'/'+x.path)===x.sha256}));
const docs=[root+'/README.md',root+'/REPORT.md',root+'/GENERATION.md','docs/handoffs/2026-11-17.md','docs/art/afterlight-lessons-2026-11-17.md'];
const links=[];
for(const f of docs)for(const m of fs.readFileSync(f,'utf8').matchAll(/\[[^\]]*\]\(([^)]+)\)/g)){const url=m[1];if(/^(https?:|#)/.test(url))continue;const p=path.resolve(path.dirname(f),decodeURIComponent(url.split('#')[0]));links.push({document:f,target:url,exists:fs.existsSync(p)});}
const result={createdAt:new Date().toISOString(),assetAndRuntimeHashes:checks.length,hashMismatches:checks.filter(x=>!x.match),localLinks:links.length,missingLinks:links.filter(x=>!x.exists)};
fs.writeFileSync(root+'/qa/package-check.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));process.exitCode=result.hashMismatches.length||result.missingLinks.length?1:0;
