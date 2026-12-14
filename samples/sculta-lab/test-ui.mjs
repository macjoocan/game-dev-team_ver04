import {chromium} from 'playwright-core';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const b=await chromium.launch({executablePath:process.env.CHROME_PATH || (process.platform==='win32' ? path.join(process.env.PROGRAMFILES,'Google/Chrome/Application/chrome.exe') : undefined)});
try{
const dir='samples/sculta-lab/',page=await b.newPage({offline:true,viewport:{width:1360,height:850}});
let errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.goto(pathToFileURL(path.resolve(dir+'index.html')).href);
const check=async()=>{await page.evaluate(async()=>{await Promise.all(Array.from(document.images,x=>x.decode()))})};
await check();
await page.screenshot({path:dir+'view.png',fullPage:true});
for(const id of ['factory','lamp','crate','crystal']){
 await page.click('[data-id="'+id+'"]');
 for(let i=0;i<8;i++){await check();assert.equal(await page.locator('input').inputValue(),String(i));await page.click('#next')}
 assert.equal(await page.locator('#glb').getAttribute('href'),'models/'+id+'.glb');
}
await page.click('#play');await page.waitForFunction(()=>document.querySelector('input').value!=='0');await page.click('#play');
await page.setViewportSize({width:390,height:780});await check();
assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
await page.screenshot({path:dir+'mobile.png',fullPage:true});
await page.setViewportSize({width:1100,height:1350});
await page.evaluate(()=>{
 const m=document.querySelector('main');m.innerHTML='<header><div><small>AFTERLIGHT &nbsp; / &nbsp; NIGHT SHIFT</small><h1>야간 작업장</h1></div><p>Blender 3D &nbsp; / &nbsp; 단순 축소 &nbsp; / &nbsp; PixelOE 96px</p></header>';
 for(const id of ['factory','lamp','crate','crystal']){
   const j=models.findIndex(m=>m.id===id);const section=document.createElement('section');section.style.cssText='grid-template-columns:120px 1fr 1fr 1fr;margin:12px 0';
   section.innerHTML='<div><b>'+models[j].label+'</b><p>'+models[j].triangles+' tris</p></div>'+sprites[j][0].map((u,k)=>'<article style="padding:3px;text-align:center"><img style="height:234px;image-rendering:'+(k?'pixelated':'auto')+'" src="'+u+'"><p>'+['Blender','단순 축소','PixelOE'][k]+'</p></article>').join('');
   m.append(section)
 }
});
await check();await page.locator('main').screenshot({path:dir+'comparison.png'});
assert.deepEqual(errors,[]);console.log('4 models, 32 angle changes, auto-rotate, mobile 390px, console errors: 0');
}finally{await b.close()}
