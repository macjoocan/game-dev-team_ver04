// Generate validated GLBs without changing the user's open scene.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {yard} from './sculta-yard.mjs';
import {checkServer} from './sculta-mcp-check.mjs';

const usage = "Usage: node skills/asset-3d-pipeline/scripts/sculta-props.mjs [--out DIR] [--recipes DIR] [--pkg DIR] [--mcp] [--blender EXE] [--python EXE]";
if (process.argv.length === 2 || process.argv.slice(2).some(arg => arg === "--help" || arg === "-h")) {
  console.log(usage);
} else {
  try {
    const {values:opt}=parseArgs({options:{out:{type:'string'},recipes:{type:'string'},pkg:{type:'string'},blender:{type:'string'},python:{type:'string'},mcp:{type:'boolean'}}});
    const root=path.resolve(opt.out||'out/sculta-lab');
    const pkg=path.resolve(opt.pkg||'.art-tools/sculta/node_modules/sculta-3d');
    const here=path.dirname(fileURLToPath(import.meta.url));
    function run(cmd,args,log){
     const r=spawnSync(cmd,args,{encoding:'utf8',windowsHide:true,maxBuffer:32*1024*1024,env:{...process.env,PYTHONUTF8:'1'}});
     if(log)fs.writeFileSync(path.join(root,log),r.stdout||'');
     if(r.error)throw r.error;
     if(r.status!==0)throw Error([cmd,'exit',r.status,r.stderr?.slice(-800),r.stdout?.slice(-400)].join(' '));
     return r.stdout;
    }
    fs.mkdirSync(root,{recursive:true});
    const version=JSON.parse(fs.readFileSync(path.join(pkg,'package.json'),'utf8')).version;
    if(version!=='0.4.6')throw Error('Expected sculta-3d@0.4.6');
    if(opt.mcp)await checkServer(pkg,path.join(root,'mcp'));
    const recipes=opt.recipes?Object.fromEntries(fs.readdirSync(opt.recipes).filter(s=>/^[a-z][a-z0-9_-]*\.sculta$/.test(s)).map(s=>[s.slice(0,-7),fs.readFileSync(path.join(opt.recipes,s),'utf8')])):yard();
    if(!Object.keys(recipes).length)throw Error('No .sculta files');
    const models=[];
    for(const [id,code] of Object.entries(recipes)){
     const src=path.join(root,id+'.sculta'),dest=path.join(root,id+'.glb');
     fs.writeFileSync(src,code);
     const r=JSON.parse(run(process.execPath,[path.join(pkg,'bin/sculta.mjs'),'eval','--strict','--json','--scene','--out',dest,src],id+'.strict.json'));
     const pieces=Object.values(r.parts);
     if(!r.ok||!pieces.length||pieces.some(p=>!p.watertight||!p.consistent_winding||p.degenerate_faces||p.non_manifold_edges||p.nan_verts||p.volume<=0))throw Error(id+' geometry failed');
     const bytes=fs.readFileSync(dest);
     if(bytes.toString('ascii',0,4)!=='glTF'||bytes.readUInt32LE(8)!==bytes.length)throw Error(id+' invalid GLB');
     const gltf=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)));
     // Repeated parts share a mesh. Check named instances and their triangle counts.
     const instances=gltf.nodes.filter(node=>Number.isInteger(node.mesh));
     if(instances.length!==pieces.length||new Set(instances.map(n=>n.name)).size!==pieces.length)throw Error(id+' missing or duplicate parts');
     for(const node of instances){
       const count=gltf.meshes[node.mesh].primitives.reduce((sum,p)=>sum+gltf.accessors[p.indices].count/3,0);
       if(count!==r.parts[node.name]?.tris)throw Error(id+' glTF triangle mismatch '+node.name);
     }
     const item={id,parts:pieces.length,triangles:pieces.reduce((n,p)=>n+p.tris,0),bytes:bytes.length};
     models.push(item);console.log(item);
    }
    fs.writeFileSync(path.join(root,'raw.json'),JSON.stringify({version,models},null,2));
    if(opt.blender){
     run(opt.blender,['--background','--factory-startup','--python-exit-code','1','--python',path.join(here,'sculta-blender.py'),'--',root],'blender.log');
     console.log('Blender export and renders complete');
     if(opt.python){
       const lab=path.resolve(here,'../../char-art-system/scripts/sprite-lab.py');
       for(const name of ['nearest','pixeloe']){
         run(opt.python,[lab,'export','--source',path.join(root,'renders'),'--out',path.join(root,name),'--size','96','--colors','32','--fps','8','--pixel',...(name==='pixeloe'?['--pixeloe']:[])],name+'.log');
       }
       run(process.execPath,[path.join(here,'sculta-report.mjs'),root],'report.log');
       console.log(path.join(root,'index.html'));
     }
    }else if(opt.python)throw Error('--python requires --blender');
  } catch (err) {
    const message = String(err?.message ?? err).split(/\r?\n/, 1)[0];
    console.error("Sculta props: " + message);
    process.exitCode = 3;
  }
}
