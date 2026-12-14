import {chromium} from 'playwright-core';
import {fileURLToPath} from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || (process.platform==='win32' ? process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe' : undefined),args:['--enable-unsafe-swiftshader']});
try{
 const p=await browser.newPage({offline:true,viewport:{width:1536,height:960},reducedMotion:'reduce'});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.log(m.text().slice(0,600))}});
 await p.goto(new URL('index.html',import.meta.url).href);
 await p.waitForSelector('body[data-ready]',{state:'attached',timeout:30000});
 const noUI=await p.addStyleTag({content:'body>*:not(canvas){visibility:hidden!important}'});
 async function snap(name){
 await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 await p.screenshot({path:name+'.png',timeout:40000});console.log(name)
 }
 async function click(s){await p.locator(s).evaluate(b=>b.click());}
 await snap('harbor');
 for(const m of ['chunky','fine','3d','dot']){
  await click('[data-mode="'+m+'"]');if(m!=='dot')await snap(m);
 }
 for(const [i,id] of ['square','market','pier'].entries()){
 await click('nav button:nth-child('+(i+2)+')');await snap(id)
 }
 await noUI.evaluate(el=>el.remove());await p.locator('nav button').first().click();await snap('viewer');
 await p.click('#plus');await p.click('#minus');await p.mouse.move(410,480);await p.mouse.down();await p.mouse.move(747,438,{steps:2});await p.mouse.up();await p.click('#play');await p.waitForTimeout(510);await p.click('#play');
 await p.setViewportSize({width:390,height:844});await p.click('[data-mode="fine"]');await p.click('[data-mode="dot"]');await snap('mobile');
 assert.equal(await p.evaluate(()=>['nav','section','aside'].every(q=>{const r=document.querySelector(q).getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})),true);
 assert.deepEqual(errors,[]);console.log('Offline WebGL2, 4 styles, 4 views, 390 x 844, errors:',errors.length)
}finally{await browser.close()}
