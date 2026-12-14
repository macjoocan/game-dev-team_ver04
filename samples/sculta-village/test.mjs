import {chromium} from 'playwright-core';
import {fileURLToPath} from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const b=await chromium.launch({executablePath:process.env.CHROME_PATH || (process.platform==='win32' ? process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe' : undefined),args:['--enable-unsafe-swiftshader']});
const p=await b.newPage({offline:true,viewport:{width:1440,height:900},reducedMotion:'reduce'});
const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text());if(m.type()!=='log')console.log(m.text().slice(0,450))});
try{
 await p.goto(new URL('index.html',import.meta.url).href);
 await p.waitForSelector('body[data-ready]',{state:'attached',timeout:30000});
 const snap=async name=>{await p.waitForTimeout(450);await p.screenshot({path:name+'.png',timeout:45000});console.log(name)};
 await snap('harbor');
 if(!process.argv.includes('--fast')){
 for(const [i,id] of ['square','market','pier'].entries()){
 const el=p.locator('nav button').nth(i+1);await el.click();assert.equal(await el.getAttribute('aria-pressed'),'true');await snap(id)
 }
 await p.click('#plus');await p.click('#minus');await p.mouse.move(520,450);await p.mouse.down();await p.mouse.move(810,494,{steps:3});await p.mouse.up();
 await snap('orbit');await p.locator('nav button').first().click();
 await p.setViewportSize({width:390,height:844});await snap('mobile');
 assert.equal(await p.evaluate(()=>document.querySelector('nav').getBoundingClientRect().left>0),true);
 await p.click('#play');await p.waitForTimeout(600);await p.click('#play');
 }
 assert.deepEqual(errors,[]);console.log('offline local page, WebGL2, errors:',errors.length)
}finally{console.log(errors);await b.close()}
