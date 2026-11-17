export const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function createGame(config){
  return {c:config.game,eventsConfig:config.events,time:0,hero:{x:config.game.startX,face:1,hp:config.game.health,state:'idle',age:0,inv:0,dodgeCooldown:0,combo:0,buffer:0,didHit:false,travel:0},enemies:[610,1010].map((x,id)=>({id,x,hp:config.game.enemyHealth,face:-1,state:'idle',age:0,cooldown:0})),events:[],stop:0,powered:false,won:false,lost:false,kills:0};
}
function setState(p,state){p.state=state;p.age=0;p.didHit=false;}
export function step(g,dt,input={}){
  dt=clamp(dt,0,0.05); g.events=[]; g.time+=dt;
  const p=g.hero,c=g.c;
  if(g.won||g.lost)return g;
  if(input.attack)p.buffer=c.attackBuffer;
  else p.buffer=Math.max(0,p.buffer-dt);
  if(g.stop>0){g.stop=Math.max(0,g.stop-dt);return g;}
  p.age+=dt;p.inv=Math.max(0,p.inv-dt);p.dodgeCooldown=Math.max(0,p.dodgeCooldown-dt);
  const locked=['attack','dodge','hurt'].includes(p.state);
  if(!locked){
    if(input.dodge&&p.dodgeCooldown<=0){setState(p,'dodge');p.dodgeCooldown=c.dodgeCooldown;p.inv=Math.max(p.inv,c.dodgeDuration);g.events.push({type:'dodge',x:p.x});}
    else if(p.buffer>0){p.combo=(p.combo+1)%3;setState(p,'attack');p.buffer=0;g.events.push({type:'swing',x:p.x});}
    else {const axis=clamp(input.axis||0,-1,1);if(axis){p.face=Math.sign(axis);const d=axis*(input.run?c.runSpeed:c.walkSpeed)*dt;p.x+=d;p.travel+=Math.abs(d);const state=input.run?'run':'walk';if(p.state!==state)setState(p,state);}else if(p.state!=='idle')setState(p,'idle');}
  }
  if(p.state==='dodge'){p.x+=p.face*c.dodgeSpeed*dt;if(p.age>=c.dodgeDuration)setState(p,'idle');}
  if(p.state==='hurt'&&p.age>=0.3)setState(p,'idle');
  if(p.state==='attack'){
    if(p.age<c.attackActive)p.x+=p.face*35*dt;
    if(p.age>=c.attackActive&&!p.didHit){
      p.didHit=true;
      for(const e of g.enemies){const dx=e.x-p.x;if(e.hp>0&&Math.abs(dx)<=c.attackRange&&dx*p.face>=-12){
        e.hp=Math.max(0,e.hp-c.attackDamage);e.x=clamp(e.x+p.face*22,70,c.worldWidth-60);e.state=e.hp?'hurt':'dead';e.age=0;e.cooldown=c.enemyRecovery;
        if(!e.hp)g.kills++;
        const fx=g.eventsConfig[p.combo===0?'hit_heavy':'hit_light'];g.stop=fx.hitStopFrames/60;
        g.events.push({type:'hit',x:e.x,face:p.face,heavy:p.combo===0,dead:!e.hp});
      }}
    }
    if(p.age>=c.attackDuration)setState(p,'idle');
  }
  p.x=clamp(p.x,60,c.worldWidth-65);
  for(const e of g.enemies){
    e.age+=dt;e.cooldown=Math.max(0,e.cooldown-dt);
    if(e.hp<=0)continue;
    if(e.state==='hurt'){if(e.age>=0.42){e.state='idle';e.age=0;}continue;}
    const dx=p.x-e.x;
    if(e.state==='windup'){
      if(e.age>=c.enemyWindup){e.state='punch';e.age=0;
        if(Math.abs(dx)<c.enemyRange+15&&dx*e.face>=-15&&p.inv<=0){p.hp=Math.max(0,p.hp-c.enemyDamage);p.inv=c.hurtInvulnerable;setState(p,'hurt');p.x=clamp(p.x+e.face*18,60,c.worldWidth-65);g.events.push({type:'damage',x:p.x});if(!p.hp)g.lost=true;}
      }continue;
    }
    if(e.state==='punch'){if(e.age>0.3){e.state='idle';e.cooldown=c.enemyRecovery;e.age=0;}continue;}
    e.face=Math.sign(dx)||e.face;
    if(Math.abs(dx)<c.enemyRange&&e.cooldown<=0){e.state='windup';e.age=0;g.events.push({type:'warning',x:e.x});}
    else if(Math.abs(dx)<380&&Math.abs(dx)>c.enemyRange-5){e.x+=e.face*c.enemySpeed*dt;e.state='walk';}
    else e.state='idle';
  }
  if(input.interact&&Math.abs(p.x-c.powerX)<c.interactRange&&g.enemies.every(e=>!e.hp)){g.powered=true;g.won=true;g.events.push({type:'complete',x:p.x});}
  return g;
}
export function heroFrame(g){
  const p=g.hero;
  if(p.state==='walk')return Math.floor(p.travel/13)%6;
  if(p.state==='run')return 6+Math.floor(p.travel/17)%6;
  if(p.state==='attack'){
    const t=p.age;return 12+(t<0.07?0:t<0.16?1:t<0.19?2:t<0.26?3:t<0.37?4:5);
  }
  if(p.state==='hurt')return 20+Math.min(1,Math.floor(p.age/0.14));
  if(p.state==='dodge')return 22+Math.min(1,Math.floor(p.age/0.16));
  return 18+Math.floor(p.age/0.8)%2;
}
export function enemyFrame(e){return e.hp<=0?7:e.state==='hurt'?6:e.state==='windup'?4:e.state==='punch'?5:e.state==='walk'?1+Math.floor(e.age*6)%3:0;}
