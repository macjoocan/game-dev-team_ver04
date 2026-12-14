import fs from 'node:fs';
import path from 'node:path';
import {readPNG} from '../../../scripts/lib-png-read.mjs';
const usage = "Usage: node skills/asset-3d-pipeline/scripts/sculta-report.mjs DIR";
if (process.argv.length === 2 || process.argv.slice(2).some(arg => arg === "--help" || arg === "-h")) {
  console.log(usage);
} else {
  try {
    if (process.argv[2].startsWith("-") || process.argv.length > 3) throw Error(usage);
    const root=path.resolve(process.argv[2]||'out/sculta-lab');
    const read=n=>JSON.parse(fs.readFileSync(path.join(root,n),'utf8'));
    const png=n=>'data:image/png;base64,'+fs.readFileSync(path.join(root,n)).toString('base64');
    const models=read('render.json'),raw=read('raw.json'),labels={factory:'벽돌 작업장',lamp:'황동 가로등',crate:'화물 상자',crystal:'수정 동력원'};
    const assets=[],sprites=[];
    for(const [i,m] of models.entries()){
     const frames=[];
     for(let k=0;k<8;k++){
      const frame='frame_'+String(i*8+k).padStart(4,'0')+'.png';
      const render='renders/'+m.id+'_0'+k+'.png';
      const imgs=[render,'nearest/'+frame,'pixeloe/'+frame];
      for(const file of imgs){
        const {width:w,height:h,data}=readPNG(path.join(root,file));
        let solid=0;
        if(w!==h||w!==(file===render?384:96))throw Error('size '+file);
        for(let a=3;a<data.length;a+=4){
         if(file!==render&&data[a]!==0&&data[a]!==255)throw Error('alpha '+file);
         if(data[a]<128)continue;
         const j=(a-3)/4,x=j%w,y=Math.floor(j/w);
         if(x===0||x===w-1||y===0||y===h-1)throw Error('clipped '+file);
         solid++;
        }
        if(solid<100)throw Error('empty '+file);
      }
      frames.push({zDegrees:-45*k,render,nearest:imgs[1],pixeloe:imgs[2]});
     }
     sprites.push(frames.map(f=>[f.render,f.nearest,f.pixeloe].map(png)));
     const origin=raw.models.find(a=>a.id===m.id);
     assets.push({...m,label:labels[m.id]||m.id,rawBytes:origin.bytes,stableId:'env.sculta.'+m.id,model:'models/'+m.id+'.glb',license:'Project-authored geometry; source recipes included',recipe:m.id+'.sculta',status:'review',frames});
    }
    const manifest={generator:'sculta-3d@'+raw.version,unit:'m',up:'Y',pivot:'ground, authored XY origin',spriteOrigin:'top left',collision:false,lods:1,assets};
    fs.writeFileSync(path.join(root,'manifest.json'),JSON.stringify(manifest,null,2));
    const html=`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>AFTERLIGHT · 야간 작업장</title>
    <style>
    *{box-sizing:border-box}body{background:#0d151b;color:#edf3f6;font:15px/1.55 "Malgun Gothic",sans-serif;margin:0}
    main{max-width:1270px;margin:auto;padding:32px 4vw 44px}header,nav,section,footer{display:flex;align-items:center;gap:12px;flex-wrap:wrap}header{justify-content:space-between;border-bottom:1px solid #33444c;padding-bottom:20px}h1{font-size:29px;margin:6px 0}small{font:600 12px/1.6 system-ui;letter-spacing:2px;color:#e9b570}p,output{color:#a8beca;font-size:14px}p{margin:0}nav{margin:22px 0}button,a{font:inherit;color:#bbced8;border:1px solid #364b58;background:#182630;padding:8px 15px;border-radius:7px;cursor:pointer;text-decoration:none}button:hover,a:hover{border-color:#ecae5a}button[aria-pressed=true]{color:#151e21;background:#efba70;border-color:#efba70}section{display:grid;grid-template-columns:repeat(3,1fr)}article{padding:16px;background:linear-gradient(#182832,#203747);border:1px solid #324957;border-radius:10px;overflow:hidden}article b{display:block}article img{display:block;width:100%;aspect-ratio:1;object-fit:contain}article:not(:first-child) img,.scale img{image-rendering:pixelated}footer{margin:18px 0}input{accent-color:#ebb56d;width:200px;max-width:34vw}aside{display:flex;gap:24px;flex-wrap:wrap;align-items:center;padding-top:16px;border-top:1px solid #34434b}a{margin-left:auto}.scale{display:flex;align-items:center;gap:6px}.scale img{width:96px;height:96px}button:focus-visible{outline:2px solid #98fffc}@media(max-width:700px){main{padding:16px}section{gap:5px}article{padding:5px;font-size:11px}article p{font-size:10px}nav{gap:5px}button,a{padding:6px;font-size:12px}h1{font-size:23px}aside{gap:10px}header small{font-size:10px}}
    </style>
    <main><header><div><small>AFTERLIGHT &nbsp; / &nbsp; SCULTA 3D</small><h1>야간 작업장</h1><p>같은 각도에서 3D 렌더와 두 가지 도트 변환을 비교하세요.</p></div><small>08 VIEWS &nbsp; / &nbsp; 32 COLORS</small></header>
    <nav></nav><section><article><b>Blender</b><p>원본 렌더 · 384px</p><img alt="Blender 렌더"></article><article><b>단순 축소</b><p>최근접 · 96px</p><img alt="최근접 축소"></article><article><b>PixelOE</b><p>윤곽 보정 · 96px</p><img alt="PixelOE 결과"></article></section>
    <footer><button id="prev" aria-label="이전 각도">◀</button><input aria-label="방향" type="range" min="0" max="7" value="0"><button id="next" aria-label="다음 각도">▶</button><output></output><button id="play">자동 회전</button><a id="glb" download>GLB 저장</a></footer>
    <aside><div><small>ACTUAL SIZE</small><p>단순 축소 / PixelOE</p></div><div class="scale"><img alt="축소 1배"><img alt="윤곽 보정 1배"></div><div id="stats"></div></aside></main>
    <script>
    const models=${JSON.stringify(assets)},sprites=${JSON.stringify(sprites)},$=s=>document.querySelector(s);
    let i=Math.max(0,models.findIndex(m=>m.id==='factory')),k=0,timer;
    const buttons=models.map((m,n)=>{const b=document.createElement('button');b.textContent=m.label;b.dataset.id=m.id;b.onclick=()=>{i=n;show(k)};$('nav').append(b);return b});
    function show(a){k=(a+8)%8;const m=models[i];buttons.forEach((b,n)=>b.setAttribute('aria-pressed',i===n));
    document.querySelectorAll('img').forEach((im,j)=>im.src=sprites[i][k][[0,1,2,1,2][j]]);
    $('input').value=k;$('output').value=(k+1)+' / 8  ·  '+k*45+'°';
    $('#stats').textContent=m.triangles.toLocaleString()+' tris   ·   '+m.dimensions.map(x=>x.toFixed(2)).join(' × ')+' m';
    $('#glb').href=m.model;$('#glb').download=m.id+'.glb'}
    $('#next').onclick=()=>show(k+1);$('#prev').onclick=()=>show(k-1);$('input').oninput=e=>show(+e.target.value);
    $('#play').onclick=()=>{if(timer){clearInterval(timer);timer=null}else timer=setInterval(()=>show(k+1),620);$('#play').textContent=timer?'정지':'자동 회전'};
    show(0)
    </script></html>`;
    fs.writeFileSync(path.join(root,'index.html'),html);
    console.log('assets',assets.length,'directions',sprites.flat().length,'images',sprites.flat(2).length);
  } catch (err) {
    const message = String(err?.message ?? err).split(/\r?\n/, 1)[0];
    console.error("Sculta report: " + message);
    process.exitCode = 3;
  }
}
