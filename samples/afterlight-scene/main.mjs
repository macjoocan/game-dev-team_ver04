import {createGame,step,heroFrame,enemyFrame,clamp} from './model.mjs';
import {PostRenderer} from './renderer.mjs';
import {DepthBackdrop} from './depth-backdrop.mjs';
import {SpriteLighting} from './sprite-lighting.mjs';
const $=s=>document.querySelector(s),canvas=$('#game');
const options={effects:true,depth:true,actorLight:true,bloom:true,fog:true,rain:true,reduced:matchMedia('(prefers-reduced-motion: reduce)').matches};
let backdrop,relighter;const pointer={x:0,y:0};
let game,config,post,images,started=false,paused=false,last=0,clock=0,camera=0,shake=0,shakeLife=0,particles=[],dustDistance=0,audio;
const keys=new Set(),pressed=new Set(),touch=new Set();
const layer=document.createElement('canvas');layer.width=960;layer.height=540;const ctx=layer.getContext('2d',{alpha:false});
const occluders=document.createElement('canvas'),revealedActors=document.createElement('canvas');
for(const c of [occluders,revealedActors]){c.width=960;c.height=540;}
const occlusionCtx=occluders.getContext('2d'),revealCtx=revealedActors.getContext('2d');
const loading=$('#loading');
const loadImage=src=>new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(Error('이미지를 불러오지 못했습니다: '+src));im.src=src;});
function sound(kind){
 if(!audio||options.reduced)return;
 const osc=audio.createOscillator(),gain=audio.createGain();osc.connect(gain);gain.connect(audio.destination);
 const t=audio.currentTime,hit=kind==='hit';osc.type=hit?'triangle':'sine';osc.frequency.setValueAtTime(hit?135:280,t);osc.frequency.exponentialRampToValueAtTime(hit?40:80,t+.11);gain.gain.setValueAtTime(.035,t);gain.gain.exponentialRampToValueAtTime(.0001,t+.15);osc.start(t);osc.stop(t+.16);
}
function reset(){game=createGame(config);camera=0;particles=[];shake=0;dustDistance=0;keys.clear();pressed.clear();touch.clear();$('#result').classList.add('hidden');$('#hint').classList.remove('show');updateHud();}
function begin(){started=true;paused=false;document.body.classList.add('playing');$('#intro').classList.add('hidden');reset();canvas.focus();if(!audio){const A=window.AudioContext||window.webkitAudioContext;if(A)audio=new A();}audio?.resume();}
function updateHud(){
 $('#health').innerHTML=Array.from({length:config.game.health},(_,i)=>`<i class="${i<game.hero.hp?'':'empty'}"></i>`).join('');$('#health').setAttribute('aria-label',`체력 ${game.hero.hp} / ${config.game.health}`);
 $('#objective').textContent=game.won?'전원 복구 완료':game.kills===2?'우측 전원함으로 이동 · E 복구':`경비를 지나 전원을 복구하세요 · ${game.kills}/2`;
}
function handleEvents(){for(const e of game.events){
 if(e.type==='hit'||e.type==='damage'){
  const f=config.events[e.heavy?'hit_heavy':'hit_light'];shake=f.shake.amplitudePx;shakeLife=f.shake.durationMs/1000;sound('hit');
  for(let i=0;i<16;i++)particles.push({x:e.x,y:config.game.ground-58,vx:(i%2?1:-1)*(25+i*13),vy:-70-(i*41)%140,life:.2+(i%5)*.055,max:.42,color:i%3?'#edb866':'#bce0db',kind:'spark'});
  updateHud();
 }
 if(e.type==='swing')sound('swing');
 if(e.type==='complete'||game.lost){updateHud();}
 }
 if(game.won||game.lost){$('#result-kicker').textContent=game.won?'POWER RESTORED':'SIGNAL LOST';$('#result-title').textContent=game.won?'다시 켜진 불빛':'잠시 숨을 고르고';$('#result-text').textContent=game.won?'마지막 전차가 당신을 기다립니다.':'경비가 팔을 당길 때 회피하고, 빈틈을 노려보세요.';$('#result').classList.remove('hidden');}
}
function drawSprite(name,frame,x,face,alpha=1,reflection=false,painter=ctx){
 const cols=name==='hero'?6:4;painter.save();painter.globalAlpha=alpha;painter.translate(Math.round(x-camera),config.game.ground);painter.scale(face,reflection?-.46:1);painter.imageSmoothingEnabled=false;
 if(options.effects&&options.actorLight)painter.drawImage(relighter.render(name,frame,x,face,game.powered),-80,-132);
 else painter.drawImage(images[name],frame%cols*160,Math.floor(frame/cols)*144,160,144,-80,-132,160,144);painter.restore();
}
function castShadow(name,frame,a){
 if(!options.effects||!options.actorLight)return;
 const lamp=config.lighting.lights.reduce((best,l)=>Math.hypot(l.x-a.x,l.y-config.game.ground)<Math.hypot(best.x-a.x,best.y-config.game.ground)?l:best);
 const shear=clamp((lamp.x-a.x)/(config.game.ground-lamp.y),-1.3,1.3)*.65;
 ctx.save();ctx.globalAlpha=.22;ctx.filter='brightness(0)';ctx.transform(a.face,0,shear,-.18,Math.round(a.x-camera),config.game.ground+1);ctx.drawImage(relighter.render(name,frame,a.x,a.face,game.powered),-80,-132);ctx.restore();
}
function light(x,y,r,color,alpha){const grad=ctx.createRadialGradient(x,y,0,x,y,r);grad.addColorStop(0,color);grad.addColorStop(1,'transparent');ctx.save();ctx.globalAlpha=alpha;ctx.fillStyle=grad;ctx.fillRect(x-r,y-r,r*2,r*2);ctx.restore();}
function render(dt){
 const r=config.render,p=game.hero,ground=config.game.ground;
 const target=clamp(p.x+r.cameraLookAhead*p.face-410,0,config.game.worldWidth-960);
 camera=options.reduced?target:camera+(target-camera)*(1-Math.exp(-r.cameraEase*dt));
 const shakeAmount=options.reduced?0:shake*Math.max(0,shakeLife/.14);const sx=Math.sin(clock*140)*shakeAmount,sy=Math.cos(clock*117)*shakeAmount*.45;
 ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle='#101c24';ctx.fillRect(0,0,960,540);ctx.save();ctx.translate(Math.round(sx),Math.round(sy));
 ctx.imageSmoothingEnabled=false;ctx.drawImage(backdrop.render(camera,clock,options,pointer,game.powered),0,0);
 if(options.effects){
  ctx.globalCompositeOperation='screen';light(1030-camera,30,240,'#ae6624',.12);light(1215-camera,365,140,'#e68c35',game.powered?.30:.09);
  if(options.fog){
   // Moving light shafts sit behind characters; atmosphere is not baked motion.
   ctx.save();ctx.globalAlpha=.035;ctx.fillStyle='#d6b67b';ctx.beginPath();ctx.moveTo(1060-camera,-30);ctx.lineTo(1120-camera,-30);ctx.lineTo(850-camera,ground);ctx.lineTo(660-camera,ground);ctx.closePath();ctx.fill();ctx.restore();
  }ctx.globalCompositeOperation='source-over';
 }
 const hf=heroFrame(game);
 if(options.effects){ctx.save();ctx.beginPath();ctx.rect(0,ground+1,960,90);ctx.clip();drawSprite('hero',hf,p.x,p.face,r.reflection,true);for(const e of game.enemies)drawSprite('enemy',enemyFrame(e),e.x,e.face,r.reflection*.8,true);ctx.restore();}
 // Ground contact shadows remain subtle and follow the foot pivot.
 for(const a of [p,...game.enemies]){ctx.fillStyle='#05101488';ctx.beginPath();ctx.ellipse(a.x-camera+6,ground,28,4,0,0,Math.PI*2);ctx.fill();}
 castShadow('hero',hf,p);for(const e of game.enemies)castShadow('enemy',enemyFrame(e),e);
 for(const e of game.enemies){drawSprite('enemy',enemyFrame(e),e.x,e.face,e.hp?1:.62);
  if(started&&e.hp>0&&Math.abs(e.x-p.x)<270){ctx.fillStyle='#071018c0';ctx.fillRect(e.x-camera-18,ground-126,36,3);ctx.fillStyle='#bfa16f';ctx.fillRect(e.x-camera-18,ground-126,36*e.hp/config.game.enemyHealth,3);}
  if(e.state==='windup'&&!options.reduced){ctx.save();ctx.globalAlpha=.55;ctx.strokeStyle='#f3b467';ctx.lineWidth=2;ctx.beginPath();ctx.arc(e.x-camera,ground-60,35,Math.PI,Math.PI+Math.PI*2*clamp(e.age/config.game.enemyWindup,0,1));ctx.stroke();ctx.restore();}
 }
 drawSprite('hero',hf,p.x,p.face,p.inv>0&&p.state==='hurt'?.78:1);
 // One short contact arc, localized around the baton, never a full-screen flash.
 if(p.state==='attack'&&p.age>.17&&p.age<.31&&options.effects&&!options.reduced){
  const t=(p.age-.17)/.14;ctx.save();ctx.translate(p.x-camera,ground-67);ctx.scale(p.face,1);ctx.globalAlpha=(1-t)*.65;ctx.strokeStyle='#d3e5d1';ctx.lineWidth=3;ctx.beginPath();ctx.ellipse(25,0,68,41,-.2,-1.3,1.0);ctx.stroke();ctx.lineWidth=8;ctx.globalAlpha=(1-t)*.12;ctx.stroke();ctx.restore();
 }
 if(!options.reduced){
  if(['walk','run'].includes(p.state)&&p.travel-dustDistance>28){dustDistance=p.travel;for(let i=0;i<3;i++)particles.push({x:p.x-5*p.face,y:ground-1,vx:-p.face*(8+i*8),vy:-8-i*5,life:.25+i*.06,max:.4,color:'#afc1be',kind:'splash'});}
  for(const a of particles){ctx.save();ctx.globalAlpha=clamp(a.life/a.max,0,1)*.72;ctx.fillStyle=a.color;ctx.strokeStyle=a.color;if(a.kind==='spark'){ctx.lineWidth=1.4;ctx.beginPath();ctx.moveTo(a.x-camera,a.y);ctx.lineTo(a.x-camera-a.vx*.018,a.y-a.vy*.018);ctx.stroke();}else{ctx.fillRect(Math.round(a.x-camera),Math.round(a.y),2,2);}ctx.restore();}
 }
 if(options.effects&&options.rain&&!options.reduced){ctx.save();ctx.lineWidth=.65;for(let i=0;i<r.rainCount;i++){const x=((i*137.31-clock*95-camera*.15)%1100+1100)%1100-60,y=(i*61.71+clock*(290+i%7*15))%600-30;ctx.strokeStyle=i%4?'#9ab7c82a':'#b0c7d34b';ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x-5,y+17);ctx.stroke();}for(let i=0;i<18;i++){const phase=(clock*.8+i*.137)%1;ctx.strokeStyle=`rgba(164,190,191,${(1-phase)*.16})`;ctx.beginPath();ctx.ellipse((i*97-camera*.6+1200)%1000,ground+12+(i*17)%65,2+phase*9,1+phase*2,0,0,Math.PI*2);ctx.stroke();}ctx.restore();}
 // Foreground opacity is constant. Reveal only actor pixels actually covered
 // by its alpha mask, rather than fading the entire column at a distance cutoff.
 occlusionCtx.clearRect(0,0,960,540);occlusionCtx.save();occlusionCtx.globalAlpha=.85;
 occlusionCtx.drawImage(images.foreground,Math.round(-160-camera*r.foregroundParallax),-100,260,680);occlusionCtx.drawImage(images.foreground,Math.round(1420-camera*r.foregroundParallax),-100,260,680);
 if(options.effects&&options.depth){const fx=950-camera*r.foregroundParallax;occlusionCtx.globalAlpha=.95;occlusionCtx.filter='blur(1px)';occlusionCtx.drawImage(images.foreground,Math.round(fx),-135,210,680);}occlusionCtx.restore();
 ctx.drawImage(occluders,0,0);
 revealCtx.clearRect(0,0,960,540);
 for(const e of game.enemies)drawSprite('enemy',enemyFrame(e),e.x,e.face,e.hp?1:.62,false,revealCtx);
 drawSprite('hero',hf,p.x,p.face,p.inv>0&&p.state==='hurt'?.78:1,false,revealCtx);
 revealCtx.globalCompositeOperation='destination-in';revealCtx.drawImage(occluders,0,0);revealCtx.globalCompositeOperation='source-over';
 ctx.save();ctx.globalAlpha=r.occludedActorAlpha;ctx.drawImage(revealedActors,0,0);ctx.restore();
 if(game.powered&&options.effects){ctx.globalCompositeOperation='screen';light(1220-camera,385,150,'#efb15e',.19);ctx.globalCompositeOperation='source-over';}
 ctx.restore();
 // Cinematic bars are drawn after all scene elements, before postprocessing.
 ctx.fillStyle='#05090c';ctx.fillRect(0,0,960,r.letterbox);ctx.fillRect(0,540-r.letterbox,960,r.letterbox);
 post.render(layer,clock,options);
 if(started&&!game.won&&!game.lost){const near=Math.abs(p.x-config.game.powerX)<config.game.interactRange;const warning=game.enemies.some(e=>e.state==='windup'&&Math.abs(e.x-p.x)<140);const hint=near?(game.kills===2?'E · 전차역 전원 복구':'전원을 복구하려면 경비를 먼저 처리하세요'):warning?'SPACE · 회피하고 빈틈을 노리세요':'';$('#hint').textContent=hint;$('#hint').classList.toggle('show',!!hint);}
}
function input(){return{axis:(keys.has('KeyD')||keys.has('ArrowRight')||touch.has('right')?1:0)-(keys.has('KeyA')||keys.has('ArrowLeft')||touch.has('left')?1:0),run:keys.has('ShiftLeft')||keys.has('ShiftRight')||touch.has('run'),attack:pressed.has('KeyJ')||pressed.has('attack'),dodge:pressed.has('Space')||pressed.has('dodge'),interact:pressed.has('KeyE')||pressed.has('interact')};}
function advanceVisuals(dt){clock+=dt;shakeLife=Math.max(0,shakeLife-dt);for(const p of particles){p.life-=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.vy+=180*dt;}particles=particles.filter(p=>p.life>0);}
function tick(now){const dt=last?Math.min((now-last)/1000,.05):1/60;last=now;if(!document.hidden&&!paused){if(started){step(game,dt,input());handleEvents();}else game.hero.age+=dt;pressed.clear();advanceVisuals(dt);render(dt);}requestAnimationFrame(tick);}
const controlKeys=['KeyA','KeyD','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight','KeyJ','Space','KeyE'];
canvas.addEventListener('pointermove',e=>{const b=canvas.getBoundingClientRect();pointer.x=((e.clientX-b.left)/b.width-.5)*config.render.pointerDepthPx;pointer.y=((e.clientY-b.top)/b.height-.5)*config.render.pointerDepthPx;});canvas.addEventListener('pointerleave',()=>{pointer.x=0;pointer.y=0;});
window.addEventListener('keydown',e=>{if(!started||e.target.matches('input,button')&&e.code==='Space')return;if(controlKeys.includes(e.code)){e.preventDefault();keys.add(e.code);if(!e.repeat)pressed.add(e.code);}});
window.addEventListener('keyup',e=>keys.delete(e.code));window.addEventListener('blur',()=>{keys.clear();pressed.clear();touch.clear();});document.addEventListener('visibilitychange',()=>{last=0;keys.clear();pressed.clear();touch.clear();});
for(const b of document.querySelectorAll('[data-action]')){b.addEventListener('pointerdown',e=>{e.preventDefault();b.setPointerCapture(e.pointerId);touch.add(b.dataset.action);pressed.add(b.dataset.action);});for(const type of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(type,()=>touch.delete(b.dataset.action));}
$('#settings').onclick=()=>{const open=$('#panel').hidden;$('#panel').hidden=!open;$('#settings').setAttribute('aria-expanded',String(open));paused=open&&started;keys.clear();if(!open)canvas.focus();};
for(const name of Object.keys(options)){const box=$('#'+name);box.checked=options[name];box.onchange=()=>{options[name]=box.checked;render(0);};}
$('#compare').onclick=()=>{options.effects=!options.effects;$('#effects').checked=options.effects;$('#compare').firstChild.textContent=options.effects?'연출 비교 ':'원본 보는 중 ';render(0);};
$('#start').onclick=begin;$('#restart').onclick=()=>{reset();canvas.focus();};$('#reset-small').onclick=()=>{begin();$('#panel').hidden=true;$('#settings').setAttribute('aria-expanded','false');};
try{
 config=await fetch('./feel.json').then(r=>{if(!r.ok)throw Error('설정 로드 실패');return r.json();});
 const [background,hero,enemy,foreground,city]=await Promise.all(['architecture.png','hero.png','enemy.png','foreground.png','city.webp'].map(n=>loadImage('./assets/'+n)));images={background,hero,enemy,foreground,city};post=new PostRenderer(canvas,config.render);backdrop=new DepthBackdrop(background,city,config.render);relighter=new SpriteLighting(images,config.lighting,config.game.ground);reset();loading.classList.add('hidden');render(0);requestAnimationFrame(tick);
 window.afterlight={get state(){return game;},get options(){return options;},get errors(){return [...post.errors,...backdrop.errors,...relighter.errors];},get config(){return config;},start:begin,reset,render:()=>render(0),pause:v=>{paused=v;},advance:(dt,i={})=>{step(game,dt,i);handleEvents();advanceVisuals(dt);render(dt);},relight:(...args)=>relighter.render(...args),get camera(){return camera;},get sourceCanvas(){return layer;},get webgl(){return post.gl;}};
}catch(e){loading.textContent=e.message;console.error(e);}
