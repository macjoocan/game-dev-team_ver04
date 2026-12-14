import {ink} from './ink.js';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
const $=q=>document.querySelector(q),msg=$('#msg'),pi=Math.PI;
main().catch(e=>{console.error(e);msg.textContent='WebGL 2를 켠 브라우저에서 열어 주세요.'});
async function main(){
 const renderer=new T.WebGLRenderer({canvas:$('canvas'),antialias:true,alpha:false,powerPreference:'high-performance'});
 const paint=ink(renderer);
 const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.1,160);
 const controls=new OrbitControls(camera,renderer.domElement);
 controls.enableDamping=true;controls.dampingFactor=.12;controls.minPolarAngle=.46;controls.maxPolarAngle=1.355;controls.minZoom=.62;controls.maxZoom=5;
 scene.background=new T.Color(0x112848);
 const gltf=await new GLTFLoader().parseAsync(Uint8Array.from(atob(ASSET),c=>c.charCodeAt(0)).buffer,'');
 const town=gltf.scene,water=town.getObjectByName('Water');scene.add(town);
 const cold=new T.HemisphereLight(0xb2ceff,0xb799d7,1.46);scene.add(cold);
 const sun=new T.DirectionalLight(0xa1d6ff,2.14);sun.position.set(-11,21,-11);
 sun.castShadow=true;Object.assign(sun.shadow.camera,{left:-19,right:19,bottom:-18,top:18,near:1,far:65});sun.shadow.camera.updateProjectionMatrix();
 sun.shadow.mapSize.set(2048,2048);sun.shadow.normalBias=.022;sun.shadow.bias=-.0003;sun.shadow.radius=2;scene.add(sun);
 const fill=new T.DirectionalLight(0xffc5a1,.59);fill.position.set(6,5,11);scene.add(fill);
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;
 const mat=new T.MeshLambertMaterial({vertexColors:true});
 town.traverse(o=>{if(!o.isMesh||o===water)return;
 if(!o.name.endsWith('_Ember')){o.material=mat;o.castShadow=o.receiveShadow=true;}
 });
 const rt=new T.WebGLRenderTarget(768,512),mirror=camera.clone();
 const ocean=new T.ShaderMaterial({
 uniforms:{ref:{value:rt.texture},time:{value:0},size:{value:new T.Vector2()}},
 vertexShader:`varying vec3 p; void main(){p=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
 fragmentShader:`varying vec3 p; uniform float time; uniform sampler2D ref; uniform vec2 size;
 float hash(vec2 q){return fract(sin(dot(q,vec2(11.27,47.45)))*14375.21);}
 float wave(vec2 q){vec2 i=floor(q),f=fract(q);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
 void main(){
 vec2 uv=gl_FragCoord.xy/size;vec2 q=p.xz;
 float t=time*.46;
 float n=wave(q*vec2(1.4,9.)+vec2(t,t*.8))*.63+wave(q*vec2(2.8,15.)-vec2(t,t*.2))*.37;
 vec2 dis=vec2(n-.5,wave(1.2*q+vec2(t,0.))-.5);
 vec3 reflection=texture2D(ref,vec2(uv.x,1.-uv.y)+dis*vec2(.019,.008)).rgb;
 float coast=1.-smoothstep(0.,7.,length(max(abs(q)-vec2(11.,6.8),0.)));
 vec3 sea=mix(vec3(.009,.038,.097),vec3(.013,.155,.185),coast);
 vec3 color=sea*(.7+.55*n)+reflection*.49+smoothstep(.77,.84,n)*vec3(.065,.15,.18)*(.26+.74*coast);
 gl_FragColor=vec4(color,1.);
 #include <colorspace_fragment>
 }`});
 water.material=ocean;
 function tex(fn){
 const c=document.createElement('canvas');c.width=c.height=128;const ctx=c.getContext('2d'),g=ctx.createRadialGradient(64,64,0,64,64,64);
 for(let [p,a] of fn)g.addColorStop(p,'rgba(255,255,255,'+a+')');ctx.fillStyle=g;ctx.fillRect(0,0,128,128);return new T.CanvasTexture(c)
 }
 const flare=tex([[0,1],[.1,.79],[.32,.34],[.62,.087],[1,0]]),blob=tex([[0,1],[.48,.77],[1,0]]),quad=new T.PlaneGeometry(1,1);
 const glass=(color,opacity)=>new T.SpriteMaterial({map:flare,color,depthWrite:false,transparent:true,opacity,blending:T.AdditiveBlending});
 function sprite(x,y,z,w,h,material){const s=new T.Sprite(material);s.position.set(x,y,z);s.scale.set(w,h,1);scene.add(s);return s}
 function disk(x,y,z,w,h,color,opacity,add){
 const m=new T.MeshBasicMaterial({map:blob,color,opacity,transparent:true,depthWrite:false,blending:add?T.AdditiveBlending:T.NormalBlending});
 const p=new T.Mesh(quad,m);p.rotation.x=-pi/2;p.scale.set(w,h,1);p.position.set(x,y,z);scene.add(p);
 }
 for(const [x,y,z,w,h] of WATERFRONT.shadows)disk(x,y,z,w,h,0x040825,.62,false);
 for(const [x,y,z,w,c,a] of WATERFRONT.halos)sprite(x,y,z,w,w,glass(c,a));
 for(const [x,y,z,w,b,c] of WATERFRONT.lights){
 const h=z>8?-.12:z< -4?1.37:.024;
 disk(x,h,z,w*1.34,w*1.34,c?0x00ddff:0xff8d2b,c?.32:.23,true);
 }
 const puffs=[];for(const [x,y,z] of WATERFRONT.smoke)for(let j=0;j<7;j++){
 const m=new T.SpriteMaterial({map:blob,transparent:true,opacity:.18,color:0x94bacd,depthWrite:false});
 puffs.push({x,y,z,j,s:sprite(x,y,z,.47,.47,m)});
 }
 const dust=[],spark=glass(0xffdd74,.87),ice=glass(0x6ffaff,.98);
 for(let j=0;j<96;j++){let k=j<26,w=k?.174:.146;const s=sprite(0,0,0,w,w,k?ice:spark);dust.push(s)}
 const views=[[0,2.95,.27,.366,.568,1],[.25,1.67,1.2,.24,.381,2.52],[-4.49,1.48,3.93,.585,.235,2.84],[1.72,.55,8.41,.38,.31,2.29]];
 let active=0,dirty=true,move=null,t=0,last=0,playing=!matchMedia('(prefers-reduced-motion: reduce)').matches;
 const menu=Array.from(document.querySelectorAll('nav button'));
 function pose(i,animate=true){
 active=i;const [x,y,z,b,a,k]=views[i],to=new T.Vector3(x,y,z),pos=to.clone().addScaledVector(new T.Vector3(Math.sin(b)*Math.cos(a),Math.sin(a),Math.cos(b)*Math.cos(a)),51);
 menu.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
 const zoom=k*(i>0&&innerWidth<innerHeight?1.4:1);
 if(animate&&playing)move={from:camera.position.clone(),p:controls.target.clone(),to,pos,time:performance.now(),zoom,start:camera.zoom};
 else{camera.position.copy(pos);controls.target.copy(to);camera.zoom=zoom;camera.updateProjectionMatrix();controls.update();dirty=true;move=null}
 }
 controls.addEventListener('start',()=>move=null);controls.addEventListener('change',()=>dirty=true);
 menu.forEach((b,i)=>b.onclick=()=>pose(i));
 function zoom(f){move=null;camera.zoom=T.MathUtils.clamp(camera.zoom*f,.62,5);camera.updateProjectionMatrix();dirty=true}
 $('#minus').onclick=()=>zoom(.82);$('#plus').onclick=()=>zoom(1/.82);
 function mode(){const b=$('#play');b.title=playing?'움직임 멈추기':'움직임 재생';b.setAttribute('aria-label',b.title);b.textContent=playing?'Ⅱ':'▶';dirty=true}
 $('#play').onclick=()=>{playing=!playing;mode()};mode();
 let style='dot';
 const styles=Array.from(document.querySelectorAll('section button'));
 for(const btn of styles)btn.onclick=()=>{
  style=btn.dataset.mode;for(const b of styles)b.setAttribute('aria-pressed',String(b===btn));document.body.classList.toggle('normal',style==='3d');dirty=true
 };
 function resize(){
 const w=innerWidth,h=innerHeight,aspect=w/h,half=Math.max(12.85,15.24/aspect);
 renderer.setPixelRatio(Math.min(Math.max(devicePixelRatio,w<620?2:1),2));renderer.setSize(w,h);renderer.getDrawingBufferSize(ocean.uniforms.size.value);
 rt.setSize(Math.max(256,Math.floor(w*.57)),Math.max(256,Math.floor(h*.57)));
 Object.assign(camera,{left:-half*aspect,right:half*aspect,top:half,bottom:-half});camera.updateProjectionMatrix();pose(active,false);
 }
 addEventListener('resize',resize);resize();
 function reflect(){
 mirror.copy(camera);mirror.position.y=-2-camera.position.y;
 mirror.lookAt(controls.target.x,-2-controls.target.y,controls.target.z);
 water.visible=false;renderer.setRenderTarget(rt);renderer.render(scene,mirror);renderer.setRenderTarget(null);water.visible=true;
 }
 function frame(now){
 requestAnimationFrame(frame);
 const elapsed=now-last;if(elapsed<28&&!dirty&&!move)return;
 if(move){
 const m=move,u=Math.max(0,Math.min(1,(now-m.time)/850)),s=u*u*(3-2*u);
 camera.position.lerpVectors(m.from,m.pos,s);controls.target.lerpVectors(m.p,m.to,s);camera.zoom=T.MathUtils.lerp(m.start,m.zoom,s);camera.updateProjectionMatrix();if(u>=1)move=null;
 dirty=true;
 }
 controls.update();last=now;
 if(!playing&&!dirty)return;
 if(playing)t+=Math.min(.09,elapsed*.001);
 for(let {x,y,z,s,j} of puffs){
 const f=(j/7+t*.19)%1;s.position.set(x+1.92*f*f,y+3.77*f,z+.27*Math.sin(f*6));s.scale.setScalar(.49+f*1.36);s.material.opacity=.245*(1-f);
 }
 dust.forEach((s,j)=>{
 let a=j*2.41+t*(j<26?.52:.082);
 if(j<26)s.position.set(.18+Math.cos(a)*1.15,.88+(j*.382+t*.65)%3.75,1.44+Math.sin(a)*1.15);
 else s.position.set(10*Math.cos(j*2.49)+Math.sin(a),1.77+1.366*Math.sin(a*3),Math.sin(j*1.992)*6+1);
 s.scale.setScalar((.132+Math.sin(2*t+j)*.068)*(j<26?1.4:1));
 });
 ocean.uniforms.time.value=style==='3d'?t:Math.floor(t*12)/12;
 if(dirty)reflect();paint(scene,camera,ocean.uniforms,style);dirty=false;
 document.body.dataset.ready='true';msg.hidden=true;
 }
 frame(performance.now());
}
