// Capture the real stage canvas at fixed game ticks. Run from the repository after npm ci.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {chromium} from 'playwright-core';

const here=path.dirname(fileURLToPath(import.meta.url)), out=process.argv[2]||path.join(here,'qa/first-slash-timing.gif');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'stage-slash-'));
const exe=process.env.CHROME_BIN || [chromium.executablePath(),process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES,'Google/Chrome/Application/chrome.exe'),
  '/usr/bin/chromium','/usr/bin/google-chrome','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p=>p && fs.existsSync(p));
let browser;
try {
  if(!exe)throw Error('CHROME_BIN에 Chrome 경로를 지정하세요.');
  browser=await chromium.launch({executablePath:exe,headless:true});
  const page=await browser.newPage();
  const mime={'.html':'text/html','.mjs':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.jpg':'image/jpeg'};
  await page.route('http://stage.local/**',async route=>{
    const rel=new URL(route.request().url()).pathname.slice(1)||'index.html', file=path.resolve(here,rel);
    if(!file.startsWith(here+path.sep)||!fs.statSync(file,{throwIfNoEntry:false})?.isFile()){await route.fulfill({status:404});return;}
    await route.fulfill({path:file,contentType:mime[path.extname(file)]});
  });
  await page.addInitScript(()=>{
    let now=0,next=[];
    performance.now=()=>now;
    window.requestAnimationFrame=f=>next.push(f);
    window.step=()=>{now+=1000/60;const callbacks=next;next=[];for(const fn of callbacks)fn(now);};
  });
  await page.goto('http://stage.local/');
  await page.waitForFunction(()=>window.stageDebug?.state.ready,null,{polling:50});
  const {frames,firstHit}=await page.evaluate(()=>{
    const api=window.stageDebug;api.start();api.hold('KeyD',true);
    for(let i=0;i<180;i++){
      window.step();
      const {player,enemies}=api.state;if(enemies[0].x-player.x<=122)break;
    }
    api.hold('KeyD',false);
    const canvas=document.querySelector('#game'), crop=document.createElement('canvas');
    crop.width=384;crop.height=240;
    const ctx=crop.getContext('2d');ctx.imageSmoothingEnabled=false;
    const {player,camera}=api.state, left=Math.max(0,player.x-camera-220);
    let firstHit=null;const frames=[];
    for(let tick=0;tick<44;tick++){
      if(tick===4)api.press('attack');
      window.step();const state=api.state;
      if(state.stats.hits && firstHit===null)firstHit=tick;
      if(tick%2===0){
        ctx.drawImage(canvas,left,265,560,350,0,0,crop.width,crop.height);
        frames.push(crop.toDataURL('image/png').split(',')[1]);
      }
    }
    return {frames,firstHit};
  });
  if(firstHit===null)throw Error('표적에 첫 베기가 닿지 않았습니다.');
  frames.forEach((s,i)=>fs.writeFileSync(path.join(tmp,String(i).padStart(3,'0')+'.png'),Buffer.from(s,'base64')));
  fs.mkdirSync(path.dirname(path.resolve(out)),{recursive:true});
  const script=['from pathlib import Path','from PIL import Image','import sys',
    'frames=[Image.open(p).convert("RGB") for p in sorted(Path(sys.argv[1]).glob("*.png"))]',
    'frames[0].save(sys.argv[2], save_all=True, append_images=frames[1:], duration=[(round((i+1)*100/30)-round(i*100/30))*10 for i in range(len(frames))], loop=0, disposal=2)'].join('\n');
  const py=spawnSync(process.env.PYTHON_BIN||'python',['-c',script,tmp,out],{stdio:'inherit'});
  if(py.status!==0)throw Error('GIF 저장에 Python과 Pillow가 필요합니다.');
  console.log(JSON.stringify({file:out,gameFps:60,attackInputTick:4,firstHit,frames:frames.length}));
}finally{try{await browser?.close();}finally{fs.rmSync(tmp,{recursive:true,force:true});}}
