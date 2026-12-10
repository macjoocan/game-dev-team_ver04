// node samples/afterlight-courier/capture-motion.mjs http://127.0.0.1:4186/hand-bones/combat.html [combo|motion]
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';

const url=process.argv[2];
if(!url)throw Error('실행 중인 전투 리플레이의 주소를 지정하세요.');
const mode=process.argv[3]??'combo';
if(!['combo','motion'].includes(mode))throw Error('비교 모드는 combo 또는 motion입니다.');
const out=path.join(path.dirname(fileURLToPath(import.meta.url)),'preview');
const chrome=[process.env.CHROME_BIN,chromium.executablePath(),process.env.ProgramFiles && path.join(process.env.ProgramFiles,'Google/Chrome/Application/chrome.exe')].find(p=>p && fs.existsSync(p));
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'courier-motion-'));
let browser;
try{
  browser=await chromium.launch({executablePath:chrome,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width:1040,height:800},deviceScaleFactor:1,reducedMotion:'reduce'});
  await page.goto(url);
  await page.waitForFunction(()=>window.combatReplay || window.replayError,null,{timeout:120000});
  const settings=await page.evaluate(mode=>{
    if(window.replayError)throw Error(window.replayError);
    window.combatReplay.setMode(mode);
    for(const id of ['a','b'])Object.assign(document.getElementById(id).style,{width:'448px',height:'380px'});
    return window.combatReplay.input;
  },mode);
  if(settings.fps!==60)throw Error('이 캡처는 60Hz 입력을 30fps 영상으로 저장합니다.');
  for(let tick=0;tick<settings.ticks;tick+=2){
    const encoded=await page.evaluate(t=>{
      window.combatReplay.show(t);
      const canvas=document.createElement('canvas');canvas.width=898;canvas.height=422;
      const g=canvas.getContext('2d');g.fillStyle='#19282d';g.fillRect(0,0,898,422);
      for(const [lane,id] of ['a','b'].entries()){
        const x=450*lane;g.fillStyle=lane?'#a9dfc7':'#dce4df';
        g.font='bold 18px "Malgun Gothic", sans-serif';g.fillText(document.getElementById(id+'-title').textContent,x+15,27);
        g.drawImage(document.getElementById(id),x,42);
      }
      return canvas.toDataURL('image/png').split(',')[1];
    },tick);
    fs.writeFileSync(path.join(temporary,String(tick/2).padStart(3,'0')+'.png'),Buffer.from(encoded,'base64'));
  }
  const input=['-hide_banner','-loglevel','error','-y','-framerate','30','-i',path.join(temporary,'%03d.png')];
  for(const [suffix,options] of [
    ['gif',['-filter_complex','split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=bayer:bayer_scale=4','-loop','0']],
    ['mp4',['-vf','crop=448:380:450:42','-c:v','libx264','-pix_fmt','yuv420p','-crf','17','-movflags','+faststart']]
  ]){
    const file=path.join(out,(mode==='combo'?'combat-combo-v3':'combat-motion-v2')+'.'+suffix);
    execFileSync('ffmpeg',[...input,...options,file],{stdio:'inherit'});
    console.log(file);
  }
}finally{
  try{await browser?.close();}finally{
    if(path.dirname(temporary)===path.resolve(os.tmpdir()) && path.basename(temporary).startsWith('courier-motion-'))fs.rmSync(temporary,{recursive:true,force:true});
  }
}
