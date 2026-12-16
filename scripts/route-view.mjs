export function play(data) {
  const {cards,config:c,tools}=data;
  const $=id=>document.getElementById(id);
  function el(tag,txt) {
    const n=document.createElement(tag);
    n.textContent=txt;
    return n;
  }
  const letters='ABC', labels={fly:'배달',repair:'수선',detour:'우회',overtime:'추가 비행',return:'귀환'};
  const ends={win:'배달 완료',return:'귀환 완료',hull:'기낭 손상으로 운항 중단',deadline:'해가 떴어요'};
  const attempts=[];
  const draw=paintSky(document.querySelector('canvas'),c);
  let course=data.course,selected=0,game,slots;
  document.title=data.title+' · 항로 비교';
  $('title').textContent=data.title;
  const tabs=cards.map((card,i)=>{
    const button=el('button','');
    button.append(el('b',letters[i]),el('span',card.title),el('small',card.kit.split('-').map(k=>tools[k]).join(' + ')));
    button.onclick=()=>{selected=i;render(true);};
    document.querySelector('nav').append(button);
    return button;
  });
  const fresh=card=>({id:card.id,course,actions:[],state:game.start(card.kit)});
  function reset(){
    game=routeCore(c,makeRng(runSeed(data.seed,course-1)));
    slots=cards.map(fresh);
    render(true);
  }
  function choose(action){
    const slot=slots[selected], old=slot.state;
    if(!game.actions(old).includes(action)) return;
    const next=game.move(old,action);
    if(!slot.actions.length) attempts.push(slot);
    slot.actions.push(action);
    slot.state=next;
    slot.outcome= action==='detour' ? '구름길로 우회해 돌풍을 피했어요.' :
      action==='repair' ? '기낭 한 칸을 수선했어요.' :
      action==='return' ? '추가 비행을 포기하고 돌아왔어요.' :
      (next.hull<old.hull?'돌풍으로 기낭 한 칸을 잃었어요. ':'')+
      (!next.hull?'더 날 수 없어요.':next.delivered>old.delivered?
        next.delivered+'번째 섬에 불을 켰어요.':'안개 때문에 집을 찾지 못했어요.');
    render(false);
  }
  function render(snap){
    const slot=slots[selected],s=slot.state,card=cards[selected];
    const options=game.actions(s),extra=options.includes('overtime');
    const storm=game.forecast(s);
    tabs.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===selected)));
    draw(s.delivered,snap);
    $('course').textContent='항로 '+course+'  ·  시드 '+data.seed+'  ·  세 안의 날씨는 같아요';
    $('score').textContent=s.delivered+' / '+c.stops;
    $('hp').textContent='♥'.repeat(s.hull)+'♡'.repeat(c.hull-s.hull);
    $('hp').setAttribute('aria-label',s.hull+' / '+c.hull);
    $('bells').textContent=Math.max(0,c.beats-s.turn)+'회';
    $('weather').textContent=s.end?'운항 종료':extra?'마지막 기회':storm?'⚠ 돌풍 예고':s.tools.includes('bell')?'돌풍 없음':'예보 없음';
    $('headline').textContent=s.end?ends[s.end]:extra?'한 번 더 날까요, 돌아갈까요?':
      storm?'돌풍이 다가와요. 우회할까요?':'해 뜨기 전에 '+c.stops+'곳에 빛을 배달하세요';
    const hint=s.end?(s.end==='win'?'모든 섬이 밝아졌어요.':'배달하지 못한 섬이 '+(c.stops-s.delivered)+'곳 남았어요.'):
      extra?'추가 비행의 돌풍 확률은 '+Number((c.finalStorm*100).toFixed(2))+'%예요.':
      storm?'우회하면 한 차례 쉬고 기낭을 지켜요.':'행동할 때마다 종이 한 번 울려요. 기낭이 다 찢어지면 멈춥니다.';
    $('message').textContent=(slot.outcome?slot.outcome+' ':'')+hint;
    $('trail').textContent=slot.actions.length?'선택 순서  ·  '+slot.actions.map(a=>labels[a]).join('  /  '):
      '버튼이나 숫자 키로 선택하세요. 위에서 안을 바꿔도 진행 상황은 그대로예요.';
    $('save').disabled=!attempts.length;
    $('actions').replaceChildren();
    function button(label,invoke,enabled=true) {
      const index=$('actions').children.length;
      const b=el('button',label);
      if(!index)b.className='primary';
      b.prepend(el('kbd',String(index+1)));
      b.disabled=!enabled;
      b.onclick=()=>{
        const focus=b.matches(':focus-visible');
        invoke();
        if(focus && !$('report').open) $('actions').firstElementChild.focus({preventScroll:true});
      };
      $('actions').append(b);
    }
    if(s.end) {
      button('다시 도전',retry);
      button('다음 안 보기',()=>{selected=(selected+1)%3;render(true);});
      button('결과 비교',compare);
    } else if(extra){
      button('추가 비행',()=>choose('overtime'));
      button('귀환',()=>choose('return'));
    } else {
      button('배달하기',()=>choose('fly'));
      for(const k of card.kit.split('-')){
        const a={bell:'detour',mend:'repair',night:'overtime'}[k];
        const reason=!s.tools.includes(k)?'사용함':k==='night'?'마지막 종 이후':k==='bell'?'돌풍 때':'손상 시';
        const active=options.includes(a);
        button(labels[a]+(active?'':' · '+reason),()=>choose(a),active);
      }
    }
    $('how').replaceChildren(...card.rules.map(r=>el('p',r)),
      el('p','배달 중 돌풍을 만나면 기낭 한 칸을 잃습니다. 안개 속에서는 배달할 수 없습니다. 우회와 수선은 한 차례를 씁니다.'),
      el('p','같은 항로 재시작은 현재 안만 초기화합니다. 다음 항로에서는 세 안이 모두 새로 시작합니다. 이전 시도는 탭을 닫거나 새로고침하기 전에 저장하세요.'));
  }
  function compare(){
    $('list').replaceChildren(...slots.map((slot,i)=>{
      const section=el('section',''),s=slot.state;
      const status=s.end?ends[s.end]:slot.actions.length?'운항 중':'시작 전';
      section.append(el('b',letters[i]+' · '+cards[i].title),
        el('p',status+' · 배달 '+s.delivered+'/'+c.stops+' · 기낭 '+s.hull+'/'+c.hull),
        el('p',slot.actions.map(a=>labels[a]).join(' / ')),el('small',cards[i].probe));
      return section;
    }));
    $('report').showModal();
  }
  function retry(){
    slots[selected]=fresh(cards[selected]);
    render(true);
  }
  $('compare').onclick=compare;
  $('close').onclick=()=>$('report').close();
  $('retry').onclick=retry;
  $('next').onclick=()=>{course=course%1000000+1;reset();};
  $('save').onclick=()=>{
    const log={version:1,kind:'route-preview',build:data.build,seed:data.seed,
      attempts:attempts.map(({id,course,actions,state})=>({id,course,actions,state}))};
    const url=URL.createObjectURL(new Blob([JSON.stringify(log,null,2)],{type:'application/json'}));
    const a=el('a','');
    a.href=url;
    a.download='route-'+course+'.json';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(url),10000);
  };
  document.addEventListener('keydown',e=>{
    if(e.repeat || e.ctrlKey || e.metaKey || e.altKey || $('report').open) return;
    if(/^[1-3]$/.test(e.key)) $('actions').children[Number(e.key)-1]?.click();
  });
  reset();
}
