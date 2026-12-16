export function mount(data){
  const {games,seed,build}=data;
  const $=id=>document.getElementById(id),canvas=document.querySelector('canvas'),modal=document.querySelector('dialog');
  function el(tag,text=''){
    const e=document.createElement(tag);e.textContent=text;return e;
  }
  function btn(label,fn){
    const b=el('button',label);b.onclick=fn;return b;
  }
  const letters='ABC',runs=[];
  function init(game,card,round){
    const run=createRun(game,card,makeRng(runSeed(seed,round-1)));
    return {run,log:{genre:game.genre,id:card.id,round,inputs:[],state:run.s}};
  }
  function setup(game,round){
    return {round,sel:0,slots:game.cards.map(c=>init(game,c,round))};
  }
  const boards=games.map(g=>setup(g,1));
  let active=0,timer=null;
  const game=()=>games[active],board=()=>boards[active],slot=()=>board().slots[board().sel];
  const tabs=games.map((g,i)=>{
    const b=btn(g.name,()=>{pause();active=i;render();});
    b.prepend(el('span','0'+(i+1)));document.querySelector('nav').append(b);return b;
  });
  function pause(){clearInterval(timer);timer=null;}
  function toggle(){
    if(timer!==null)pause();
    else timer=setInterval(()=>send('tick'),slot().run.clock);
    update(true);
  }
  function send(k){
    const {run,log}=slot();
    if(run.s.end || (k!=='tick'&&!run.legal().includes(k)))return;
    run.send(k);
    const list=log.inputs;
    if(!list.length){runs.push(log);$('save').disabled=false;}
    if(k==='tick' && typeof list.at(-1)==='number')list[list.length-1]++;
    else list.push(k==='tick'?1:k);
    if(run.s.end)pause();
    update(k!=='tick'||game().genre!=='action'||!!run.s.end);
  }
  function retry(){
    pause();
    const b=board();
    b.slots[b.sel]=init(game(),game().cards[b.sel],b.round);
    render();
  }
  function controls(){
    const box=$('controls'),{run}=slot(),{s}=run,g=game().genre;
    const next=[];
    function add(label,key,disabled=false,primary=false){
      const f=typeof key==='string'?()=>send(key):key;
      next.push({label,f,disabled,primary});
    }
    if(s.end){
      add('다시 도전',retry,false,true);
      add('결과 비교',compare);
    } else if(run.clock&&timer===null) {
      add(s.steps||s.x||s.seconds?'계속하기':'시작하기',toggle,false,true);
    } else if(g==='action'){
      add('점프 · Space','jump',false,true);add('일시정지',toggle);
    } else if(g==='rogue'){
      if(s.upgrade){add('하트 +2','heal',false,true);add('보호막 +3','ward');}
      else for(const [key,label] of Object.entries({left:'←',up:'↑',down:'↓',right:'→'})){
        add(label,key,!run.legal().includes(key));
      }
    } else if(g==='puzzle'){
      add('힌트 '+s.hints,'hint',!run.legal().includes('hint'));
      add('취소 '+s.undos,'undo',!run.legal().includes('undo'));
    } else {
      add('설비 구매 · '+run.price(),'hire',!run.legal().includes('hire'),s.cash>=run.price());
      if(run.has('boost'))add(s.rest?'가속 대기 '+s.rest:'가속','boost',!!s.rest);
      add('일시정지',toggle);
    }
    while(box.childElementCount>next.length)box.lastElementChild.remove();
    next.forEach(({label,f,disabled,primary},i)=>{
      if(!box.children[i])box.append(el('button'));
      const b=box.children[i];
      b.textContent=label;b.disabled=disabled;b.onclick=f;b.className=primary?'primary':'';
    });
  }
  const result=s=>s.end==='won'?'성공':s.end==='lost'?'실패':'진행 중';
  function update(full){
    const {run,log}=slot(),{s}=run,g=game().genre;
    drawStage(canvas,game(),run);
    const stats=run.stats(),line=document.querySelector('.stats');
    const summary=JSON.stringify(stats);
    if(line.dataset.summary!==summary){
      line.dataset.summary=summary;
      line.replaceChildren(...stats.map(([k,v])=>{const item=el('span',k);item.append(el('b',v));return item;}));
    }
    $('status').textContent=letters[board().sel]+'안 · '+(s.end?result(s):run.clock&&timer===null?
      (log.inputs.length?'일시정지':'준비'):log.inputs.length?'진행 중':'준비');
    $('note').textContent=s.end?(s.end==='won'?'목표를 달성했어요. 다른 안에서도 도전해 보세요.':'이번 판은 여기까지예요. 다른 선택도 시도해 보세요.'):
      s.upgrade?'다음 층으로 가져갈 보상을 고르세요.':s.note||
      (g==='action'?'점프 버튼이나 스페이스바로 가시를 피하세요.':
       g==='rogue'?'방향키로 열쇠를 찾으세요. 보라색 유령은 오른쪽으로 움직여요.':
       g==='idle'?'설비 '+s.units+'대 가동 중'+(s.burst?' · 두 배 생산 '+s.burst+'초':' · 잔액으로 설비를 늘리세요.'):
       '별을 모두 켜세요. 누른 칸과 상하좌우가 함께 바뀌어요.');
    if(g==='puzzle'){
      [...$('grid').children].forEach((b,i)=>{
        b.setAttribute('aria-label',(~~(i/4)+1)+'행 '+(i%4+1)+'열 '+(s.cells[i]?'켜짐':'꺼짐')+(s.tip===i?' 힌트':''));
        b.disabled=!!s.end;
      });
    }
    if(full)controls();
  }
  function render(){
    const g=game(),b=board(),card=g.cards[b.sel];
    document.body.dataset.game=g.genre;
    tabs.forEach((t,i)=>t.setAttribute('aria-pressed',String(i===active)));
    $('title').textContent=g.title;
    $('seed').textContent='시드 '+seed+' · '+b.round+'번째 판 · 세 안은 같은 조건에서 시작해요';
    $('guide').textContent=g.guide+(slot().run.clock?' 다른 안을 보거나 탭을 벗어나면 멈춰요.':'');
    const tips={
      action:slot().run.has('air')?'공중에서 한 번 더 점프할 수 있어요.':'착지한 뒤 다시 점프할 수 있어요.',
      rogue:'빨간 물약은 하트를 채워요. 하트 옆의 숫자는 보호막이에요.',
      puzzle:slot().run.has('undo')?'취소하면 직전 수를 돌려받아요.':'이번에는 취소할 수 없어요.',
      idle:slot().run.has('boost')?'가속할 때 생산량이 두 배가 돼요.':'이번 안은 설비만으로 생산해요.'
    };
    $('effects').textContent=card.probe?card.keys.map(k=>g.effects[k]).join(' / '):tips[g.genre];
    $('cards').replaceChildren(...g.cards.map((c,i)=>{
      const button=btn(c.title,()=>{pause();b.sel=i;render();});
      button.prepend(el('b',letters[i]));button.setAttribute('aria-pressed',String(i===b.sel));return button;
    }));
    $('grid').replaceChildren();
    if(g.genre==='puzzle')for(let i=0;i<16;i++)$('grid').append(btn('',()=>send('flip'+i)));
    update(true);
  }
  function compare(){
    pause();update(true);
    $('heading').textContent=game().name+' · '+board().round+'번째 판';
    $('results').replaceChildren(...board().slots.map(({run,log},i)=>{
      const section=el('section');
      const card=game().cards[i];
      section.append(el('b',letters[i]+' · '+card.title),el('p',log.inputs.length?result(run.s)+' · 입력 '+run.s.steps+'회':'시작 전'),
        el('p',run.stats().map(([k,v])=>k+' '+v).join(' / ')));
      if(card.probe)section.append(el('small',card.probe));
      return section;
    }));
    modal.showModal();
  }
  $('compare').onclick=compare;
  $('retry').onclick=retry;
  $('next').onclick=()=>{
    pause();const {sel,round}=board();
    boards[active]=setup(game(),round%1000000+1);board().sel=sel;render();
  };
  $('close').onclick=()=>modal.close();
  $('save').onclick=()=>{
    pause();update(true);
    const json=JSON.stringify({version:1,kind:'genre-preview',seed,build,runs},null,2);
    const a=el('a');a.href=URL.createObjectURL(new Blob([json],{type:'application/json'}));
    a.download='genre-runs.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
  };
  document.addEventListener('visibilitychange',()=>{if(document.hidden){pause();update(true);}});
  document.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.metaKey||e.altKey||modal.open)return;
    if(e.code==='Space'&&game().genre==='action'&&timer!==null){
      e.preventDefault();if(!e.repeat)send('jump');
    }
    if(game().genre==='rogue' && e.key.startsWith('Arrow')){
      e.preventDefault();if(!e.repeat)send(e.key.slice(5).toLowerCase());
    }
  });
  render();
}
