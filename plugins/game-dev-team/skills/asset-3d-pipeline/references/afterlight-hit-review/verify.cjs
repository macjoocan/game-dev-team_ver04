// node verify.cjs <playwright module> <review url> <evidence folder> [--frames]
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {chromium}=require(process.argv[2]);
const [, , , url, out]=process.argv;
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
const near=(a,b)=>distance(a,b)<1e-5;

async function run(){
  await fs.mkdir(out,{recursive:true});
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']});
  try{
    const page=await browser.newPage({viewport:{width:1160,height:900},deviceScaleFactor:1});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
    await page.goto(url);
    await page.waitForFunction(()=>window.afterlightHitReview,{},{timeout:60000});
    const state=()=>page.evaluate(()=>afterlightHitReview.state());
    async function seek(f){await page.locator('#scrub').evaluate((e,i)=>{e.value=i;e.dispatchEvent(new Event('input'));},f);}
    const report=await page.evaluate(()=>afterlightHitReview.report());
    const [original,skin,motion]=report.lanes;
    assert.equal(report.edgeCount,33);
    for(const lane of report.lanes){
      assert.equal(lane.frames.length,31);
      assert.equal(lane.scenarios.near.contact.frame,12);
      assert.ok(lane.scenarios.near.reaction>=12 && lane.scenarios.near.reaction<16);
      assert.equal(lane.scenarios.near.fx,12);
      assert.equal(lane.scenarios.far.contact,null);
      assert.ok(lane.scenarios.far.samples.every(s=>s.fx===null && s.headMm<1e-5));
    }
    assert.ok(near(original.scenarios.near.contact.point,motion.scenarios.near.contact.point));
    const step=(lane,i)=>distance(lane.frames[i].tip,lane.frames[i-1].tip);
    function peak(lane){return Math.max(...lane.frames.slice(13,report.returnFrame+1).map(row=>step(lane,row.frame)));}
    for(let i=0;i<31;i++){
      assert.ok(near(original.frames[i].tip,skin.frames[i].tip));
      if(i<=12 || i>=report.returnFrame)assert.ok(near(original.frames[i].tip,motion.frames[i].tip));
    }
    assert.ok(peak(motion)<peak(original));
    assert.ok(skin.frames[13].wrist.p99<original.frames[13].wrist.p99);
    async function canvasData(){return page.locator('#m').evaluate(c=>c.toDataURL());}
    await page.locator('#contact').click();
    assert.equal((await state()).frame,12);
    const first=await canvasData();
    await page.locator('#next').click();await page.locator('#prev').click();
    assert.equal(await canvasData(),first);
    await page.locator('input[value=far]').check();
    assert.equal(await page.locator('#contact').isDisabled(),true);
    assert.equal(await page.locator('#fx').isDisabled(),true);
    await page.locator('input[value=near]').check();
    await page.locator('#variant').selectOption('skin');await page.locator('#peak').click();
    assert.equal((await state()).frame,13);
    assert.equal(await page.locator('#b').isVisible(),true);
    await page.screenshot({path:path.join(out,'wrist.png'),fullPage:true});
    await page.locator('#variant').selectOption('motion');
    await page.locator('#recovery').click();
    await page.screenshot({path:path.join(out,'motion.png'),fullPage:true});
    await page.locator('#strip .tile').first().click();
    assert.equal((await state()).frame,10);
    await seek(0);await page.locator('#play').click();
    await page.waitForFunction(()=>!afterlightHitReview.state().playing && afterlightHitReview.state().frame===30);
    if(process.argv.includes('--frames')){
      const dir=path.join(out,'frames');await fs.mkdir(dir,{recursive:true});
      for(let i=0;i<31;i++){
        await seek(i);
        const data=await page.evaluate(()=>{
          const a=document.getElementById('a'),m=document.getElementById('m'),c=document.createElement('canvas');
          const ratio=a.width/(a.height*.63),w=420,h=Math.round(w/ratio);
          c.width=w*2;c.height=h+54;
          const ctx=c.getContext('2d');ctx.fillStyle='#162325';ctx.fillRect(0,0,c.width,c.height);
          ctx.font='bold 16px Malgun Gothic, sans-serif';ctx.fillStyle='#f5e4c4';
          [a,m].forEach((src,n)=>{ctx.fillText(n?'베기 모션 보정본':'원본',n*w+12,20);ctx.drawImage(src,0,0,src.width,Math.round(src.height*.63),n*w,28,w,h);});
          ctx.font='14px Malgun Gothic, sans-serif';ctx.fillText(document.getElementById('time').textContent+'   ·   게임 ¼배속',12,c.height-8);
          return c.toDataURL('image/png').split(',')[1];
        });
        await fs.writeFile(path.join(dir,String(i).padStart(3,'0')+'.png'),Buffer.from(data,'base64'));
      }
    }
    await page.setViewportSize({width:390,height:844});await page.locator('#peak').click();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.deepEqual(errors,[]);
    const validation={edgeCount:report.edgeCount,sourceFps:report.sourceFps,gameRate:report.gameRate,
      maxReturnStepCm:{original:100*peak(original),motion:100*peak(motion)},at070Cm:{original:100*step(original,14),motion:100*step(motion,14)},
      wristAt065:{original:original.frames[13].wrist,skin:skin.frames[13].wrist},near:original.scenarios.near.contact,
      reactionFrame:original.scenarios.near.reaction,effectFrame:original.scenarios.near.fx,
      missCases:report.lanes.length,exactReverseSeek:true,urlsAndPageErrors:errors};
    await fs.writeFile(path.join(out,'frames.json'),JSON.stringify(report,null,2));
    await fs.writeFile(path.join(out,'checks.json'),JSON.stringify(validation,null,2));
    console.log(JSON.stringify(validation));
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
