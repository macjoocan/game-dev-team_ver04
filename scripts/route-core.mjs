// One deterministic transition function for the browser and the synthetic A/B fixture.
export const SYNTHETIC = true;
export const PLACEHOLDER = false;
export const defaultConfig = {
  kit:'bell-mend', stops:4, beats:5, hull:2,
  storm:0.42, fog:0.16, finalStorm:0.75, finalFog:0.25
};

export function routeCore(c, rng) {
  const weather = Array.from({length:c.beats+1}, (_,i)=>({
    storm:rng.chance(i===c.beats ? c.finalStorm : c.storm),
    fog:rng.chance(i===c.beats ? c.finalFog : c.fog)
  }));
  function start(kit) {
    const tools=kit.split('-');
    if (new Set(tools).size!==2 || tools.length!==2 ||
        tools.some(k=>!['bell','mend','night'].includes(k))) throw Error('알 수 없는 항로 조합');
    return {tools,turn:0,hull:c.hull,delivered:0,end:null};
  }
  function forecast(s) {
    return !s.end && s.tools.includes('bell') && weather[s.turn].storm;
  }
  function actions(s) {
    if (s.end) return [];
    const last=s.turn===c.beats;
    const choices=last ? ['overtime','return'] : ['fly'];
    if (!last && forecast(s)) choices.push('detour');
    if (!last && s.tools.includes('mend') && s.hull<c.hull) choices.push('repair');
    return choices;
  }
  function move(s, action) {
    if (!actions(s).includes(action)) throw Error('지금 할 수 없는 행동입니다. '+action);
    if (action==='return') return {...s,end:'return'};
    const next={...s,turn:s.turn+1};
    if (action==='detour' || action==='repair') {
      const used=action==='detour'?'bell':'mend';
      next.tools=s.tools.filter(k=>k!==used);
      if (used==='mend') next.hull++;
    } else {
      const sky=weather[s.turn];
      if (sky.storm) next.hull--;
      if (next.hull>0 && !sky.fog) next.delivered++;
    }
    const limit=c.beats+Number(next.tools.includes('night'));
    if (!next.hull) next.end='hull';
    else if (next.delivered===c.stops) next.end='win';
    else if (next.turn>=limit) next.end='deadline';
    return next;
  }
  function greedy(s) {
    const options=actions(s);
    if (c.beats+Number(s.tools.includes('night'))-s.turn>c.stops-s.delivered) {
      if (options.includes('detour')) return 'detour';
      if (options.includes('repair')) return 'repair';
    }
    return options[0];
  }
  return {start,actions,forecast,move,greedy};
}

export function simulateRun({rng,config,policy}) {
  if (policy.name!=='greedy') throw Error('이 예제는 greedy 정책만 지원합니다.');
  const game=routeCore(config,rng);
  let state=game.start(config.kit);
  const picks=[];
  while (!state.end) {
    const pick=game.greedy(state);
    picks.push(pick);
    state=game.move(state,pick);
  }
  return {win:state.end==='win',length:picks.length,picks,exitStage:state.end==='hull'?'hull':'deadline'};
}
