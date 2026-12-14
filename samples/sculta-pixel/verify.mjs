import {readPNG} from '../../scripts/lib-png-read.mjs';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const palette=new Set(Object.values(JSON.parse(fs.readFileSync('palette.json','utf8')).harbor).map(h=>parseInt(h.slice(1),16)));
for(const n of ['harbor','square','market','pier','chunky','fine']){
 const {data,width,height}=readPNG(n+'.png'), set=new Set(),p=n==='chunky'?6:n==='fine'?3:4;
 const size=data.length/width/height;let broken=0,off=0;
 function color(i){return data[i]*65536+data[i+1]*256+data[i+2]}
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const c=color((y*width+x)*size);set.add(c);if(!palette.has(c))off++;
  if(c!==color(((y-y%p)*width+x-x%p)*size))broken++
 }
 console.log(n,width/p,height/p,'colors',set.size,'outside',off,'grid errors',broken);
 assert.equal(broken+off,0);assert.ok(set.size>24)
}
