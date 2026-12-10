#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const here=path.join(root,'skills/asset-3d-pipeline/references/afterlight-weapon-grip');
const options=Object.fromEntries(['review','baseline','candidate','input','out','chrome','port'].map(k=>[k,{type:'string'}]));
let flags;
try{({values:flags}=parseArgs({options:{...options,serve:{type:'boolean'},help:{type:'boolean',short:'h'}}}));}
catch(e){console.error(e.message);process.exit(2);}
if(flags.help){console.log('node scripts/courier-replay.mjs --review <모델 폴더> [--baseline 원본.glb --candidate 후보.glb --input 입력.json --out 결과] [--chrome 경로 | --serve --port 4186]');process.exit(0);}
const review=path.resolve(flags.review??'out/rig-action-silver'),impact=path.join(review,'impact-review');
const out=path.resolve(flags.out??'out/courier-combat-replay');
const routes=new Map(), add=(url,file)=>routes.set(url,path.resolve(file));
for(const name of ['combat.html','combat-view.mjs','combat-replay.mjs','combat-phrasing.mjs','combat-phrasing.json','motion-source/courier-melee.glb','hand-props.mjs','hand-crop.mjs','viewer.html','hand-view.mjs'])
  add('/hand-bones/'+name,path.join(here,name));
add('/hand-bones/weapon-attachment.mjs',path.join(here,'../../scripts/weapon-attachment.mjs'));
add('/hand-bones/combat-input.json',flags.input??path.join(here,'combat-input.json'));
add('/hand-bones/finger-grip.glb',flags.candidate??path.join(review,'hand-bones/finger-grip.glb'));
add('/impact-review/follow-through.glb',flags.baseline??path.join(impact,'follow-through.glb'));
for(const name of ['target.glb','scenario.json','swept-blade-contact.mjs'])add('/impact-review/'+name,path.join(impact,name));
for(const name of ['build/three.module.js','build/three.core.js','examples/jsm/loaders/GLTFLoader.js','examples/jsm/utils/SkeletonUtils.js','examples/jsm/utils/BufferGeometryUtils.js']){
  const installed=path.join(root,'node_modules/three',name);
  add('/impact-review/vendor/'+name,fs.existsSync(installed)?installed:path.join(impact,'vendor',name));
}
const missing=[...routes].filter(([,f])=>!fs.statSync(f,{throwIfNoEntry:false})?.isFile());
// Optional links from the hand inspector back to the prepared first-slash review.
for(const name of ['original.glb','candidate.glb','impact.png','index.html','review.css','review.mjs','scene.mjs','wrist-strain.mjs','blade-contact-review.mjs']){
  const file=path.join(impact,name);
  if(fs.statSync(file,{throwIfNoEntry:false})?.isFile())add('/impact-review/'+name,file);
}
if(routes.has('/impact-review/index.html'))add('/impact-review/',routes.get('/impact-review/index.html'));
fs.mkdirSync(out,{recursive:true});
function save(name,data){fs.writeFileSync(path.join(out,name),JSON.stringify(data,null,2)+'\n');}
function unavailable(reason){save('report.json',{status:'unavailable',reason});console.error('측정 불가 · '+reason);process.exitCode=3;}
const sha=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
async function main(){
  if(missing.length){unavailable('필요한 파일 누락 '+missing.map(([url])=>url).join(', '));return;}
  let chromium,exe;
  if(!flags.serve){
    try{({chromium}=await import('playwright-core'));}catch{unavailable('playwright-core 누락. npm ci를 실행하세요.');return;}
    const candidates=flags.chrome || process.env.CHROME_BIN ? [flags.chrome||process.env.CHROME_BIN] : [
      chromium.executablePath(),...['PROGRAMFILES','PROGRAMFILES(X86)','LOCALAPPDATA'].flatMap(key=>process.env[key]?
        ['Google/Chrome/Application/chrome.exe','Microsoft/Edge/Application/msedge.exe'].map(p=>path.join(process.env[key],p)):[]),
      '/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
    exe=candidates.find(p=>p && fs.statSync(p,{throwIfNoEntry:false})?.isFile());
    if(!exe){unavailable('Chrome 또는 Chromium 실행 파일이 필요합니다. --chrome으로 지정하세요.');return;}
  }
  const types={'.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.html':'text/html; charset=utf-8','.glb':'model/gltf-binary','.css':'text/css','.png':'image/png'};
  const server=http.createServer((req,res)=>{
    const url=new URL(req.url,'http://localhost'), file=routes.get(url.pathname);
    if(url.pathname==='/'){res.writeHead(302,{Location:'/hand-bones/combat.html'}).end();return;}
    if(!file){res.writeHead(404).end();return;}
    res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});
    fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res);
  });
  const port=Number(flags.port??(flags.serve?4186:0));
  if(!Number.isInteger(port)||port<0||port>65535)throw Error('포트 번호를 확인하세요.');
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  const url='http://127.0.0.1:'+server.address().port+'/hand-bones/combat.html';
  if(flags.serve){console.log(url);return;}
  let browser;
  try{
    try{browser=await chromium.launch({executablePath:exe,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});}
    catch(e){unavailable('브라우저를 실행하지 못했습니다. '+e.message.split('\n')[0]);return;}
    const page=await browser.newPage({viewport:{width:1100,height:790},deviceScaleFactor:1});
    await page.goto(url+'?paused=1');await page.waitForFunction(()=>window.combatReplay || window.replayError,{},{timeout:120000});
    const error=await page.evaluate(()=>window.replayError);
    if(error){if(/WebGL context|WebGLRenderer/i.test(error)){unavailable(error);return;}throw Error(error);}
    const cases={};
    const traceHash=rows=>createHash('sha256').update(JSON.stringify(rows)).digest('hex');
    let repeatHash;
    for(const mode of ['repeat','rig','queue','motion','combo']){
      await page.evaluate(mode=>window.combatReplay.setMode(mode),mode);
      const {lanes,comparison}=await page.evaluate(()=>window.combatReplay.report());
      if(mode==='repeat')repeatHash=traceHash(lanes[0].rows);
      save(mode+'-trace.json',{comparison,lanes});
      const reduced=lanes.map(({rows,...details})=>({...details,loadouts:rows.filter((r,i)=>!i||r.loadout!==rows[i-1].loadout).map(({tick,phase,loadout})=>({tick,phase,loadout}))}));
      cases[mode]={...comparison,lanes:reduced};
      if(mode==='motion' || mode==='combo'){
        cases[mode].observations=lanes.map(({rows,starts})=>{
          const entry=starts.find(s=>s.index===2)?.tick;
          const span=values=>Math.max(...values)-Math.min(...values);
          return {
            wristTravelAtHandoffM:entry?Math.hypot(...rows[entry].wrist.slice(12,15).map((v,i)=>v-rows[entry-1].wrist[12+i])):null,
            swings:[1,2].map(i=>{
              const frames=rows.filter(r=>r.phase==='slash'+i),armed=frames.filter(r=>r.blade);
              if(!frames.length)return null;
              return {clip:frames[0].clip,pelvisHeightRangeM:span(frames.map(r=>r.body[1])),
                leftFootXRangeM:span(frames.map(r=>r.body[9])),rightFootXRangeM:span(frames.map(r=>r.body[12])),
                bladeTipYRangeM:armed.length?span(armed.map(r=>r.blade[4])):null};
            })
          };
        });
      }
      if(comparison.firstDifference) {
        await page.evaluate(t=>window.combatReplay.show(t),comparison.firstDifference.tick);
        await page.locator('main').screenshot({path:path.join(out,mode+'-first.png')});
      }
      const frame=comparison.firstPoseDifference?.tick ?? lanes[0].hits[0]?.tick ?? 0;
      await page.evaluate(t=>window.combatReplay.show(t),frame);
      await page.locator('main').screenshot({path:path.join(out,mode+'-pose.png')});
    }
    const rec=await page.evaluate(()=>window.combatReplay.input);
    const checks={repeat:cases.repeat.firstDifference===null,
      attachments:Object.values(cases).every(c=>c.lanes.every(l=>l.maxSocketDelta<=1e-5))};
    if(!flags.input){
      const [a,b]=cases.queue.lanes;
      checks.followUp=a.starts.length===2 && b.starts.length===1 && a.hits.length===2 && b.hits.length===1 &&
        !!cases.queue.firstDifference && !!cases.queue.firstPoseDifference;
      checks.swapDuringSlash=a.loadouts.some(e=>e.phase.startsWith('slash') && e.loadout==='wide');
      const [before,after]=cases.motion.lanes;
      checks.motionTwoHits=[before,after].every(l=>l.starts.length===2 && l.hits.map(h=>h.attack).join(',')==='1,2');
      const controls=await page.evaluate(async()=>{
        const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');
        const {makeReplay}=await import('./combat-replay.mjs');
        const loader=new GLTFLoader(),read=url=>fetch(url).then(r=>r.json());
        const [actor,bank,body,cfg,profile]=await Promise.all([loader.loadAsync('./finger-grip.glb'),loader.loadAsync('../impact-review/target.glb'),
          loader.loadAsync('./motion-source/courier-melee.glb'),read('../impact-review/scenario.json'),read('./combat-phrasing.json')]);
        const input=window.combatReplay.input;
        const motion={animations:body.animations,profile},combo={...motion,originalFirst:true};
        const play=(record,style,scenario=cfg)=>makeReplay(actor,bank,scenario,record,false,style);
        const oneTap={...input,events:input.events.filter(e=>e.action!=='attack' || e===input.events.find(e=>e.action==='attack'))};
        const unarmed={...input,events:[{tick:0,action:'equip',value:'empty'},...input.events.filter(e=>e.action!=='equip')]};
        const selected=play(input,combo),selectedSingle=play(oneTap,combo);
        function negativeControls(style,near,single){
          const far=play(input,style,{...cfg,targetX:cfg.targetX+cfg.missOffset});
          const empty=play(unarmed,style);
          let seekDelta=0;
          for(const row of near.rows.slice().reverse()){
            near.pose(row);
            seekDelta=Math.max(seekDelta,...near.right.matrixWorld.elements.map((n,i)=>Math.abs(n-row.wrist[i])));
          }
          return {farHits:far.hits.length,emptyHits:empty.hits.length,singleHits:single.hits.length,singleSwings:single.starts.length,seekWristMaxDelta:seekDelta};
        }
        function compareBones(a,b,fromA,fromB,count){
          const pairs=[];
          a.root.traverse(n=>{if(n.isBone)pairs.push([n,b.root.getObjectByName(n.name)]);});
          let maxMatrixDelta=0;
          for(let i=0;i<count;i++){
            a.pose(a.rows[fromA+i]);b.pose(b.rows[fromB+i]);
            for(const [left,right] of pairs){
              const l=left.matrixWorld.elements,r=right.matrixWorld.elements;
              for(let j=0;j<16;j++)maxMatrixDelta=Math.max(maxMatrixDelta,Math.abs(l[j]-r[j]));
            }
          }
          return {frames:count,bones:pairs.length,maxMatrixDelta};
        }
        const handoff=selected.starts.find(s=>s.index===2).tick;
        const fixedGrip={...input,events:input.events.filter(e=>e.action!=='equip')};
        const referenceSecond=play(fixedGrip,motion),selectedSecond=play(fixedGrip,combo);
        const windup=Math.ceil(profile.swings[1].blend*input.fps)-1;
        const second=selectedSecond.rows.filter(r=>r.phase==='slash2');
        const selection={
          handoff,
          first:compareBones(play(input,null),selected,0,0,handoff),
          single:compareBones(play(oneTap,null),selectedSingle,0,0,input.ticks),
          second:compareBones(referenceSecond,selectedSecond,referenceSecond.starts[1].tick+windup,handoff+windup,second.length-windup),
        };
        const firstPress=input.events.find(e=>e.action==='attack').tick;
        const queueOpens=firstPress+Math.ceil(profile.originalFirstChainAt*input.fps-1e-6);
        selection.buffered=[firstPress+1,queueOpens+6].map(press=>{
          const events=[...oneTap.events,{tick:press,action:'attack'}].sort((a,b)=>a.tick-b.tick);
          const replay=play({...input,events},combo);
          return {press,due:Math.max(press,queueOpens),secondStart:replay.starts[1]?.tick??null,hits:replay.hits.length};
        });
        return {motion:negativeControls(motion,play(input,motion),play(oneTap,motion)),combo:negativeControls(combo,selected,selectedSingle),selection};
      });
      for(const mode of ['motion','combo']){
        const c=controls[mode];cases[mode].controls=c;
        checks[mode+'Controls']=c.farHits===0 && c.emptyHits===0 && c.singleSwings===1 && c.singleHits===1;
        checks[mode+'Seek']=c.seekWristMaxDelta<=1e-5;
      }
      const mixed=cases.combo.lanes[1],selected=controls.selection;
      cases.combo.selection=selected;
      checks.comboSourcePoses=[selected.first,selected.single,selected.second].every(c=>c.frames>0 && c.bones>0 && c.maxMatrixDelta<=1e-6);
      checks.comboBuffer=selected.buffered.every(s=>s.secondStart===s.due && s.hits===2);
      checks.comboTwoHits=mixed.hits.map(h=>h.attack).join(',')==='1,2' && mixed.hits[0].tick===before.hits[0].tick &&
        mixed.hits[1].tick-selected.handoff===after.hits[1].tick-after.starts[1].tick;
    }
    if(!flags.input){
      await page.locator('summary').click();await page.locator('#record').click();
      await page.keyboard.down('d');await page.keyboard.press('j');await page.keyboard.press('2');await page.keyboard.up('d');
      await Promise.all([page.waitForURL('**/*recorded=1*'),page.locator('#record').click()]);
      await page.waitForFunction(()=>window.combatReplay || window.replayError,null,{timeout:120000});
      const recorded=await page.evaluate(()=>window.combatReplay.input);
      await page.locator('summary').click();
      const downloaded=page.waitForEvent('download');await page.locator('#save').click();
      const saved=JSON.parse(fs.readFileSync(await (await downloaded).path(),'utf8'));
      checks.keyboardRecording=JSON.stringify(recorded.events.map(({action,value})=>[action,value??null]))===
        JSON.stringify([['run',true],['attack',null],['equip','wide'],['run',false]]) && JSON.stringify(recorded)===JSON.stringify(saved);
      save('keyboard-input.json',recorded);
    }
    await page.goto(url+'?paused=1');
    await page.waitForFunction(()=>window.combatReplay || window.replayError,null,{timeout:120000});
    const independent=await page.evaluate(()=>{window.combatReplay.setMode('repeat');return window.combatReplay.report().lanes[0].rows;});
    checks.freshPage=traceHash(independent)===repeatHash;
    const hashes=Object.fromEntries([...routes].filter(([url])=>/\.glb$|scenario\.json$|combat-(?:input|phrasing)\.json$|(?:swept-blade-contact|combat-replay|combat-view|combat-phrasing|hand-props|weapon-attachment)\.mjs$/.test(url)).map(([u,p])=>[u,sha(p)]));
    const report={status:Object.values(checks).every(Boolean)?'passed':'failed',revision:spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).stdout?.trim()||null,
      workingTreeModified:Boolean(spawnSync('git',['status','--porcelain','--','scripts/courier-replay.mjs','skills/asset-3d-pipeline'],{cwd:root,encoding:'utf8'}).stdout?.trim()),
      browser:browser.version(),fps:rec.fps,ticks:rec.ticks,repeatTraceSha256:repeatHash,hashes,checks,cases};
    save('input.json',rec);save('report.json',report);
    console.log(JSON.stringify({status:report.status,checks,output:out}));if(report.status==='failed')process.exitCode=1;
  }finally{try{await browser?.close();}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}}
}
main().catch(e=>{save('report.json',{status:'failed',reason:e.message});console.error(e.message);process.exitCode=1;});
