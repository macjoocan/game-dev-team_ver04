// Verify a completed build by reimporting each exported GLB, then test both pixel sheets.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {parseArgs} from 'node:util';

const usage = "Usage: node skills/asset-3d-pipeline/scripts/sculta-verify.mjs [--out DIR] [--blender EXE] [--checkout DIR]";
if (process.argv.length === 2 || process.argv.slice(2).some(arg => arg === "--help" || arg === "-h")) {
  console.log(usage);
} else {
  try {
    const {values}=parseArgs({options:{out:{type:'string'},blender:{type:'string'},checkout:{type:'string'}}});
    const root=path.resolve(values.out||'out/sculta-lab');
    const here=path.dirname(fileURLToPath(import.meta.url));
    const {assets}=JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8'));
    if(!assets?.length)throw Error('No assets to verify');
    const jobs=[];
    function check(id,cmd,args){
     const r=spawnSync(cmd,args,{encoding:'utf8',windowsHide:true,env:{...process.env,PYTHONUTF8:'1'},maxBuffer:16777216});
     const output=[r.stdout,r.stderr,r.error?.message].filter(Boolean).join('\n');
     fs.writeFileSync(path.join(root,id+'.log'),output);
     const code=r.error||r.signal||![0,1].includes(r.status)?3:r.status;
     jobs.push({id,code});
     console.log(id,code);
     return code;
    }
    for(const {id} of assets){
     if(!/^[a-z][a-z0-9_-]*$/.test(id))throw Error('Invalid asset id');
     const result=path.join(root,'qa-'+id+'.json');
     const code=check('qa-'+id,values.blender||'blender',['--background','--factory-startup','--python-exit-code','3','--python',path.join(here,'blender-prop-qa.py'),'--',path.join(root,'models',id+'.glb'),'--objects',id,'--checkout',path.resolve(values.checkout||'.art-tools/blender-skills'),'--out',result]);
     if(code===0){
       const {result:r,completeGeometryCheck}=JSON.parse(fs.readFileSync(result,'utf8'));
       if(!completeGeometryCheck||!r?.pass||!r.objects?.[id])jobs.at(-1).code=3;
       else jobs.at(-1).warnings=r.warnings;
     }
    }
    for(const name of ['nearest','pixeloe']){
     check('check-'+name,process.execPath,[path.resolve(here,'../../char-art-system/scripts/pixel-contract.mjs'),path.join(root,name,'sheet.png'),'--cell','96','--out',path.join(root,'check-'+name)]);
    }
    fs.writeFileSync(path.join(root,'qa.json'),JSON.stringify(jobs,null,2));
    process.exitCode=jobs.some(j=>j.code===1)?1:jobs.some(j=>j.code===3)?3:0;
  } catch (err) {
    const message = String(err?.message ?? err).split(/\r?\n/, 1)[0];
    console.error("Sculta verify: " + message);
    process.exitCode = 3;
  }
}
