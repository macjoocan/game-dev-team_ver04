// node prepare.mjs --web <Multi/web> --candidate <wrist.glb> --out <review-directory>
import { access, copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const {values} = parseArgs({options:{web:{type:'string'}, candidate:{type:'string'}, out:{type:'string'}, python:{type:'string',default:'python'}}});
if (!values.web || !values.candidate || !values.out) throw new Error('필수 인자: --web <Multi/web> --candidate <손목 GLB> --out <출력 폴더>');
const here = dirname(fileURLToPath(import.meta.url)), web = resolve(values.web), out = resolve(values.out);
const fileInWeb = p => join(web,p);
const json = async p => JSON.parse(await readFile(fileInWeb(p),'utf8'));
const fxRoot = 'assets/afterlight-motion-lab/fx-v5';
const scene = await json('src/afterlight-art-lab/scene.json');
const {swordFx} = await json('src/afterlight-cinematic/feel.json');
const combo = await json('src/afterlight-combo3d-review/feel.json');
const effect = (await json(fxRoot+'/manifest.json')).effects.find(e=>e.id==='afterlight.hit');
const three = await json('node_modules/three/package.json');
const scenario = {
  clip:'AttackDot', reactionClip:'Hit', forearm:'RightForeArm', hand:'RightHand', blade:'StudySword_Blade',
  fps:scene.courierMotion.fps, rate:scene.courierMotion.attackRate, scale:scene.courierMotion.scale,
  active:[swordFx.emitStart,swordFx.emitEnd], inspectAt:.65,
  targetX:combo.targetX, targetY:1.26, halfSize:[.32,.43,.48], missOffset:2.2,
  reactionBone:'Head', reactionThresholdMeters:.001,
  effect:{fps:effect.fps,frames:effect.frames,size:combo.impactSizes[0]},
  three:three.version, sources:{}
};
const assets = {
  'original.glb':fileInWeb('assets/afterlight-character-3d/v2-motion/final/courier-dot-motion.glb'),
  'candidate.glb':resolve(values.candidate),
  'target.glb':fileInWeb('assets/afterlight-character-3d/v10-combo/final/courier-combo.glb'),
  'impact.png':fileInWeb(fxRoot+'/'+effect.sheet),
  'swept-blade-contact.mjs':fileInWeb('src/afterlight-art-lab/swept-blade-contact.mjs')
};
const skillScripts=join(here,'../../scripts');
const files = {...assets};
for(const script of ['wrist-strain.mjs','blade-contact-review.mjs']) files[script]=join(skillScripts,script);
for (const name of ['index.html','review.css','review.mjs','scene.mjs']) files[name]=join(here,name);
for (const name of ['LICENSE','build/three.module.js','build/three.core.js','examples/jsm/loaders/GLTFLoader.js','examples/jsm/utils/BufferGeometryUtils.js','examples/jsm/utils/SkeletonUtils.js']) {
  files['vendor/'+name]=fileInWeb('node_modules/three/'+name);
}
async function exists(file) {
  try { await access(file); return true; }
  catch(error) { if(error.code==='ENOENT') return false; throw error; }
}
// Construct the complete package before publishing. A missing model or a failed
// bake leaves the previous review available. Preserve a previous folder intact.
await mkdir(dirname(out),{recursive:true});
const stage=await mkdtemp(join(dirname(out),'.afterlight-build-'));
const bundle=join(stage,'ready'), old=join(stage,'previous');
let previousMoved=false;
try {
  for (const [name,source] of Object.entries(files)) {
    if (resolve(source)===resolve(join(out,name))) throw new Error('별도 출력 폴더를 지정하세요.');
    const dest=join(bundle,name);
    await mkdir(dirname(dest),{recursive:true});
    await copyFile(source,dest);
    if (Object.hasOwn(assets,name)) scenario.sources[name]=createHash('sha256').update(await readFile(dest)).digest('hex');
  }
  const motionPath=join(bundle,'follow-through.glb'), motionRule=join(here,'follow-through.json');
  execFileSync(values.python,[join(skillScripts,'bake-motion-transition.py'),join(bundle,'original.glb'),motionRule,motionPath],{stdio:'inherit'});
  const recipe=JSON.parse(await readFile(motionRule,'utf8'));
  scenario.motionClip=recipe.name;
  scenario.returnFrame=recipe.followThrough.returnFrame;
  scenario.sources['follow-through.glb']=createHash('sha256').update(await readFile(motionPath)).digest('hex');
  await writeFile(join(bundle,'scenario.json'),JSON.stringify(scenario,null,2)+'\n');
  if(await exists(out)) {
    // Do not replace other files the user may have saved in this folder.
    const relativeFiles=async(parent,prefix='')=>{
      const names=[];
      for(const file of await readdir(parent,{withFileTypes:true})){
        const key=prefix+file.name;
        if(file.isDirectory()) names.push(...await relativeFiles(join(parent,file.name),key+'/'));
        else names.push(key);
      }
      return names;
    };
    const expected=new Set([...Object.keys(files),'scenario.json','follow-through.glb']);
    const existing=await relativeFiles(out);
    if(existing.length && (!existing.includes('scenario.json') || existing.some(key=>!expected.has(key))))
      throw new Error('출력 폴더에 다른 파일이 있습니다. 새 검수 폴더를 지정하세요.');
    await rename(out,old);
    previousMoved=true;
  }
  await rename(bundle,out);
  previousMoved=false;
} catch(error) {
  if(previousMoved && !await exists(out)) { await rename(old,out); previousMoved=false; }
  throw error;
} finally {
  if(!previousMoved) await rm(stage,{recursive:true,force:true});
}
console.log(join(out,'index.html'));
