// Clock advances only through a recorded "tick". No DOM, wall clock or implicit random draws.
export function createRun(game,card,rng) {
  const {genre:g,settings:c}=game;
  const has=id=>card.keys.includes(id);
  const s={steps:0,end:'',note:''};
  const moves={up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]};
  const clock=g==='action'? 1000/30 : g==='idle'?1000:0;
  const shuffled=n=>rng.shuffle(Array.from({length:n},(_,i)=>i));
  function floor() {
    if(has('boots')) s.ward++;
    const cells=shuffled(46).map(i=>i+1);
    Object.assign(s,{at:0,key:false,chest:cells[0],potion:cells[1],gold:cells[2],
      traps:cells.slice(3,3+c.traps),shades:cells.slice(3+c.traps,5+c.traps),upgrade:false});
  }
  function toggle(i) {
    for(const [dx,dy] of [[0,0],...Object.values(moves)]){
      const x=i%4+dx,y=Math.floor(i/4)+dy;
      if(x>=0 && x<4 && y>=0 && y<4) s.cells[y*4+x]^=1;
    }
    s.solution^=1<<i;
  }
  if(g==='action'){
    let x=235;
    const hurdles=Array.from({length:c.count},()=>{
      const obj={x,h:18+rng.int(11),hit:false,star:false};
      x+=148+rng.int(65);
      return obj;
    });
    Object.assign(s,{x:0,y:0,v:0,jumps:0,hp:c.hp+Number(has('shield')),stars:0,hurdles,finish:x-60});
  } else if(g==='rogue'){
    Object.assign(s,{level:1,hp:c.hp+Number(has('heart')),loot:0,ward:0});
    floor();
  } else if(g==='puzzle'){
    Object.assign(s,{cells:Array(16).fill(1),solution:0,history:[],tip:-1,hints:Number(has('hint'))*2,
      undos:Number(has('undo'))*2,left:c.scramble+Number(has('spare'))*3});
    // Build from a solved board, retaining a constructive solution. Avoid zero-effect patterns.
    for(const i of shuffled(16).slice(0,c.scramble)) toggle(i);
    if(s.cells.every(Boolean)) toggle(0);
  } else if(g==='idle'){
    Object.assign(s,{cash:0,total:0,units:0,burst:0,rest:0,seconds:0});
  } else throw Error('알 수 없는 장르');
  function price(){
    return Math.max(1,Math.ceil((c.price+s.units*c.step)*(has('sale') ? 0.75 : 1)));
  }
  function rate(){
    return (c.base+s.units*(has('gear')?3:2))*(s.burst?2:1);
  }
  function legal(){
    if(s.end) return [];
    if(g==='action') return s.jumps<1+Number(has('air'))?['jump']:[];
    if(g==='rogue'){
      if(s.upgrade) return ['heal','ward'];
      return Object.keys(moves).filter(k=>{
        const [dx,dy]=moves[k],x=s.at%8+dx,y=Math.floor(s.at/8)+dy;
        return x>=0&&x<8&&y>=0&&y<6;
      });
    }
    if(g==='puzzle'){
      const a=s.cells.map((_,i)=>'flip'+i);
      if (s.undos && s.history.length) a.push('undo');
      if (s.hints && s.tip<0) a.push('hint');
      return a;
    }
    return [...(s.cash>=price()?['hire']:[]),...(has('boost')&&!s.rest?['boost']:[])];
  }
  function action(k){
    if(k==='jump'){
      s.jumps++;s.v=11;
      return;
    }
    s.x+=c.speed;s.y=Math.min(114,Math.max(0,s.y+s.v));s.v--;
    if(!s.y) {s.v=0;s.jumps=0;}
    for(const o of s.hurdles){
      const d=o.x-s.x;
      if(!o.star && Math.abs(d)<10 && (Math.abs(s.y-54)<20 || has('magnet'))){
        o.star=true;s.stars++;
      }
      if(!o.hit && Math.abs(d)<14 && s.y<o.h) {
        o.hit=true;s.hp--;s.note='가시에 닿았어요. 하트 한 칸을 잃었어요.';
      }
    }
    if(!s.hp) s.end='lost';
    else if(s.x>=s.finish) s.end='won';
  }
  function rogue(k){
    if(s.upgrade){
      if(k==='heal') s.hp+=2;
      else s.ward+=3;
      s.level++;floor();s.note='새 층에 도착했어요.';
      return;
    }
    const [dx,dy]=moves[k];
    s.at+=dx+8*dy;
    s.note='';
    if(s.at===s.chest){s.key=true;s.chest=-1;s.note='열쇠를 얻었어요. 오른쪽 아래 문으로 가세요.';}
    if(s.at===s.potion){s.hp+=has('tonic')?2:1;s.potion=-1;s.note='물약을 마셨어요.';}
    if(s.at===s.gold){s.loot++;s.gold=-1;s.note='보물을 찾았어요.';}
    if(s.at===47 && s.key) {
      if(s.level===c.floors) s.end='won';
      else s.upgrade=true;
      return;
    }
    if(s.at===47) s.note='먼저 황금 열쇠를 찾으세요.';
    const trap=s.traps.includes(s.at);
    if(trap) s.traps=s.traps.filter(p=>p!==s.at);
    const caught=s.shades.includes(s.at);
    // Each shade patrols its own row, wrapping at the edge.
    s.shades=s.shades.map(p=>p%8===7?p-7:p+1);
    if(trap||caught||s.shades.includes(s.at)){
      if(s.ward){s.ward--;s.note='보호막이 막았어요.';}
      else {s.hp--;s.note='함정이나 유령에 닿아 하트 한 칸을 잃었어요.';}
    }
    if(!s.hp) s.end='lost';
  }
  function puzzle(k){
    if(k==='hint'){
      s.hints--;s.tip=31-Math.clz32(s.solution);s.note='테두리가 밝은 칸을 눌러 보세요.';
      return;
    }
    s.tip=-1;s.note='';
    if(k==='undo'){s.undos--;s.left++;toggle(s.history.pop());}
    else {const i=Number(k.slice(4)); toggle(i);s.history.push(i);s.left--;}
    if(s.cells.every(Boolean))s.end='won';
    else if(!s.left)s.end='lost';
  }
  function idle(k){
    if(k==='hire'){s.cash-=price();s.units++;return;}
    if(k==='boost'){s.burst=5;s.rest=15;return;}
    s.seconds++;
    const output=rate();
    s.cash+=output;s.total+=output;
    s.burst=Math.max(0,s.burst-1);s.rest=Math.max(0,s.rest-1);
    if(s.total>=c.target)s.end='won';
    else if(s.seconds>=c.limit)s.end='lost';
  }
  function send(k){
    if(s.end || (k==='tick'?!clock:!legal().includes(k))) throw Error('허용되지 않은 입력 '+k);
    if(k!=='tick')s.steps++;
    if(g==='action')action(k);
    if(g==='rogue')rogue(k);
    if(g==='puzzle')puzzle(k);
    if(g==='idle')idle(k);
  }
  function stats(){
    if(g==='action')return [['거리',Math.min(100,Math.floor(s.x*100/s.finish))+'%'],['하트',s.hp],['별',s.stars+'/'+c.count]];
    if(g==='rogue')return [['층',s.level+'/'+c.floors],['하트',s.hp+' + '+s.ward],['열쇠',s.key?'보유':'없음'],['보물',s.loot]];
    if(g==='puzzle')return [['밝힌 별',s.cells.filter(Boolean).length+'/16'],['남은 수',s.left],['힌트',s.hints]];
    return [['누적',s.total+'/'+c.target],['잔액',s.cash],['초당',rate()],['남은 시간',c.limit-s.seconds+'초']];
  }
  return {s,clock,send,legal,stats,price,has};
}
