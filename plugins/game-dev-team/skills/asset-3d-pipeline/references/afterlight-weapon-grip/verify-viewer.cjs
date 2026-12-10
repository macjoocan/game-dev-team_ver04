const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
function flag(name,fallback){
  const index=process.argv.indexOf(name);
  if(index<0)return fallback;
  const value=process.argv[index+1];
  if(!value||value.startsWith('--'))throw new Error('값이 필요한 옵션 '+name);
  return value;
}
const {chromium}=require(flag('--playwright',process.env.PLAYWRIGHT_MODULE||'playwright-core'));
const inputUrl=new URL(flag('--url','http://localhost:4196/hand-bones/viewer.html'));
const candidateFile=flag('--candidate',inputUrl.searchParams.get('candidate')||'finger-grip.glb');
if(!/^[A-Za-z0-9][A-Za-z0-9_-]*\.glb$/i.test(candidateFile))throw Error('후보 GLB 파일명을 확인해 주세요.');
inputUrl.searchParams.set('candidate',candidateFile);
const base=inputUrl.href;
const disk=path.resolve(flag('--assets',path.join(__dirname,'..')));
const output=path.resolve(flag('--out','hand-viewer-evidence'));
const chromePath=flag('--chrome',process.env.CHROME_BIN);
fs.mkdirSync(output,{recursive:true});
async function snap(page,sample,view,label){
  const raw=await page.locator('[data-cell="'+sample+'-'+view+'"] canvas').evaluate(c=>c.toDataURL('image/png').split(',')[1]);
  fs.writeFileSync(path.join(output,[sample,view,label].join('-')+'.png'),Buffer.from(raw,'base64'));
}
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
(async()=>{
 const browser=await chromium.launch({executablePath:chromePath,headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
 try{
  const page=await browser.newPage({viewport:{width:1190,height:1000},deviceScaleFactor:1});
  const errors=[],network={};
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  page.on('response',r=>{if(r.url().startsWith('http:'))network[new URL(r.url()).pathname]=r.status();});
  await page.goto(base,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>{const s=window.handReview?.inspect();return s?.ready==='both'||s?.error;},null,{timeout:90000});
  const first=await page.evaluate(()=>window.handReview.inspect());
  if(first.error)throw Error(first.error);
  console.log('loaded',first.ready,first.models.candidate.profile,first.models.candidate.equipment.right.parentBone);
  for(const [time,stamp] of [[.60,'060'],[.65,'065']]){
    await page.getByRole('button',{name:time.toFixed(2)+'초'}).click();
    for(const sample of ['source','candidate'])for(const view of ['palm','side'])await snap(page,sample,view,stamp);
  }
  await page.locator('#joints').check();
  for(const sample of ['source','candidate'])for(const view of ['palm','side'])await snap(page,sample,view,'065-marked');
  await page.locator('#joints').uncheck();
  await page.locator('#ghost').check();
  for(const m of ['source','candidate'])for(const v of ['palm','side'])await snap(page,m,v,'065-ghost');
  await page.locator('#ghost').uncheck();
  const hasWide=await page.locator('[data-set=wide]').isEnabled();
  if(!hasWide)throw Error('넓은 손잡이 전용 클립이 준비되지 않았습니다.');
  const swaps=await page.evaluate((hasWide)=>{
    const a=window.handReview,results=[],diff=(x,y)=>Math.max(...x.map((v,i)=>Math.abs(v-y[i])));
    const qdiff=(x,y)=>Math.max(...Object.keys(x).map(k=>Math.min(diff(x[k],y[k]),diff(x[k],y[k].map(z=>-z)))));
    for(const t of [.60,.65]){
      a.setTime(t);a.setSlot('right');a.setLoadout('paired');
      const initial=a.inspect();
      for(const id of ['short','short','paired',...(hasWide?['wide']:[]),'shield','empty','paired']){
        const before=a.inspect();a.setLoadout(id);const after=a.inspect();
        const A=after.models.source,B=after.models.candidate;
        results.push({time:t,set:id,clipTimeDrift:Math.abs(after.time-before.time),actionTimeDrift:Math.abs(B.clipTime-before.models.candidate.clipTime),
          wristDuringSwap:diff(before.models.candidate.wristWorld,B.wristWorld),wristBetweenModels:diff(A.wristWorld,B.wristWorld),
          boneDeltaAB:qdiff(A.rightFingerRotations,B.rightFingerRotations),boneDeltaReturn:id==='paired'?qdiff(B.rightFingerRotations,initial.models.candidate.rightFingerRotations):null,
          rightBoneCount:Object.keys(B.rightFingerRotations).length,sourceProfile:A.profile,profile:B.profile,
          equipment:Object.fromEntries(['source','candidate'].map(name=>[name,Object.fromEntries(['right','left'].map(slot=>{
            const p=after.models[name].equipment[slot];
            return [slot,{id:p.id,parent:p.parentBone,children:p.objects,socketVsGripWorldMaxDelta:p.matrixMaxDelta,gripSizeRawMeters:p.gripWidthDepthLengthMeters}];
          }))])),
          originalSwordReconstruction:B.equipment.originalSwordWorldMaxDelta??null});
      }
    }
    return results;
  },hasWide);
  const expected={paired:['original-sword','signal-shield'],short:['short-sword',null],wide:['wide-sword',null],shield:[null,'signal-shield'],empty:[null,null]};
  for(const s of swaps){
    assert.equal(s.clipTimeDrift,0);assert.equal(s.actionTimeDrift,0);assert.ok(s.wristDuringSwap<1e-8);assert.ok(s.wristBetweenModels<1e-8);
    assert.equal(s.rightBoneCount,15);assert.equal(s.sourceProfile,'AttackDot_FollowThrough');
    if(s.set==='shield'||s.set==='empty'){assert.equal(s.profile,'AttackDot_FollowThrough');assert.ok(s.boneDeltaAB<1e-8);}
    else{assert.equal(s.profile,s.set==='wide'?'AttackDot_WideGrip':'AttackDot_FingerGrip');assert.ok(s.boneDeltaAB>1e-4);}
    if(s.boneDeltaReturn!==null)assert.ok(s.boneDeltaReturn<1e-8);
    for(const parts of Object.values(s.equipment)){
      for(const [index,slot] of ['right','left'].entries()){
        const p=parts[slot];assert.equal(p.id,expected[s.set][index]);assert.equal(p.children,p.id?1:0);
        assert.equal(p.parent,index?'LeftForeArm':'RightHand');if(p.id)assert.ok(p.socketVsGripWorldMaxDelta<1e-5);
      }
      if(parts.right.id){
        const actual=parts.right.gripSizeRawMeters, width=s.set==='wide'?.0455:.035;
        assert.ok(Math.abs(actual[0]-width)<1e-6&&Math.abs(actual[1]-width)<1e-6&&Math.abs(actual[2]-.16)<1e-6);
      }
    }
    if(s.originalSwordReconstruction!==null)assert.ok(s.originalSwordReconstruction<1e-5);
  }
  await page.locator('[data-slot=left]').click();await page.locator('#scope').check();
  await snap(page,'source','palm','shield-overview');
  await page.locator('[data-set=short]').click();await snap(page,'source','palm','shield-cleared');
  await page.locator('[data-slot=right]').click();await snap(page,'source','palm','short-overview');
  await page.locator('[data-set=paired]').click();await snap(page,'source','palm','original-overview');
  if(hasWide){await page.locator('[data-set=wide]').click();await snap(page,'source','palm','wide-overview');await page.locator('#scope').uncheck();await snap(page,'candidate','palm','wide-grip');}
  if(hasWide)for(const set of ['short','wide']){
    await page.locator('[data-set='+set+']').click();
    for(const view of ['palm','side'])await snap(page,'candidate',view,set+'-grasp');
  }
  await page.locator('[data-set=empty]').click();await page.locator('#scope').uncheck();await snap(page,'candidate','palm','unarmed');
  const unarmed=await page.evaluate(()=>{
    const api=window.handReview;let maxQuaternionDelta=0,maxWristDelta=0;
    for(let i=0;i<31;i++){
      api.setTime(i/20);const {source:a,candidate:b}=api.inspect().models;
      maxWristDelta=Math.max(maxWristDelta,...a.wristWorld.map((x,j)=>Math.abs(x-b.wristWorld[j])));
      for(const [name,q] of Object.entries(a.rightFingerRotations)){
        const other=b.rightFingerRotations[name];
        maxQuaternionDelta=Math.max(maxQuaternionDelta,Math.min(...[1,-1].map(s=>Math.max(...q.map((x,j)=>Math.abs(x-s*other[j]))))));
      }
    }
    return {times:31,rangeSeconds:[0,1.5],maxQuaternionDelta,maxWristDelta};
  });
  assert.ok(unarmed.maxQuaternionDelta<1e-8&&unarmed.maxWristDelta<1e-8);
  await page.locator('[data-set=paired]').click();await page.locator('[data-jump=".6"]').click();
  await page.locator('#play').click();
  await page.waitForFunction(()=>{const d=window.handReview.inspect();return d.playing&&d.time>.65;});
  const during=await page.evaluate(()=>{
    const api=window.handReview,rows=[];
    for(const id of ['short','empty','paired','short','paired']){
      const before=api.inspect();api.setLoadout(id);const after=api.inspect();
      rows.push({set:id,playingBefore:before.playing,playingAfter:after.playing,clipDelta:Math.abs(after.time-before.time),
        wristDelta:Math.max(...after.models.candidate.wristWorld.map((v,i)=>Math.abs(v-before.models.candidate.wristWorld[i])))});
    }
    return {rows,time:api.inspect().time};
  });
  await page.waitForFunction(t=>Math.abs(window.handReview.inspect().time-t)>.02,during.time);
  await page.locator('#play').click();
  for(const row of during.rows){assert.ok(row.playingBefore&&row.playingAfter);assert.equal(row.clipDelta,0);assert.ok(row.wristDelta<1e-8);}
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(()=>document.querySelector('canvas').width===Math.round(document.querySelector('canvas').clientWidth));
  const mobile=await page.evaluate(()=>({viewport:innerWidth,content:document.documentElement.scrollWidth,
    canvasWidth:document.querySelector('canvas').width,canvasHeight:document.querySelector('canvas').height}));
  assert.ok(mobile.content<=mobile.viewport);assert.equal(errors.length,0);
  const deep=new URL(base);deep.searchParams.set('set','short');deep.searchParams.set('time','0.65');
  deep.searchParams.set('grip','transparent');deep.hash='side';
  await page.goto(deep.href,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.handReview?.inspect().ready==='both',null,{timeout:90000});
  const direct=await page.evaluate(()=>{const p=window.handReview.inspect();return {set:p.loadout,time:p.time,ghost:p.ghost,hash:location.hash,profile:p.models.candidate.profile};});
  assert.deepEqual(direct,{set:'short',time:.65,ghost:true,hash:'#side',profile:'AttackDot_FingerGrip'});
  const index=await page.request.get(new URL('./index.html',base).href);assert.equal(index.status(),200);
  assert.ok((await index.text()).includes('./viewer.html'));
  assert.equal(errors.length,0);
  const report={status:'verified',url:base,candidateFile,browser:browser.version(),files:{
    source:hash(disk+'/impact-review/follow-through.glb'),candidate:hash(path.join(disk,'hand-bones',candidateFile)),module:hash(disk+'/hand-bones/weapon-attachment.mjs')},
    testedTimes:[.6,.65],camerasInWristLocalSpace:first.cameras,controls:{markers:true,handSides:['right','left'],mobile},
    desktop:{width:1190,height:1000},swaps,unarmed,liveSwaps:during.rows,continuedPlayback:true,
    deepLink:{url:deep.href,resolved:direct},indexStatus:index.status(),errors,network};
  fs.writeFileSync(path.join(output,'swap-validation.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({status:report.status,sample:swaps[0],liveSwaps:during.rows.length,mobile,errors}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
