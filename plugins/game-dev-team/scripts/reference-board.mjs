// Local, self-contained comparison sheet. Only the cited links leave the page.
import { pct } from './lib-stats.mjs';
const esc = value => String(value).replace(/[&<>"']/g, ch => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[ch]);
const tag = code => ({0:'목표 안',1:'목표 밖',3:'측정 불가'})[code];
const scale = rate => (rate * 100).toFixed(3)+'%';

export function render(input, {cards,result}) {
  const p=result.plan, b=p.balance, refs=new Map(input.observations.map(r=>[r.key,r]));
  const first=result.rows.find(r=>r.bot.base)?.bot;
  const same=result.rows.every(r=>!r.bot.base || (r.bot.configHash===first.configHash && r.bot.base.p===first.base.p));
  const articles=cards.map((c,i)=>{
    const entry=result.rows[i-1];
    const ci=same ? (i?entry.bot.variant:first?.base) : null;
    const label=!ci?'측정 불가':i?tag(entry.bot.code):first.baselineJudge.verdict==='충족'?'목표 안':first.baselineJudge.verdict;
    const verdict=!ci?'결과 파일과 비교 조건을 확인하세요.':i?entry.bot.reason:first.baselineJudge.why;
    const human=entry?.human;
    const pop=human?.b ? ' · '+human.b.completed+'/'+human.b.n+'명' : '';
    const player=i ? tag(human.code)+pop+' · '+human.reason : '대안별로 이 안과 비교합니다.';
    return `<article>
      <div class="cap"><b>${'ABC'[i]}</b>${i?'대안 '+i:'기준안'}<em>${esc(refs.get(c.omitted).name)} 제외</em></div>
      <h2>${esc(c.title)}</h2><div class="chips">${c.keys.map(k=>'<span>'+esc(refs.get(k).name)+'</span>').join('')}</div>
      <p class="fork">${esc(c.fork)}</p>
      <section class="meter"><div class="stat"><strong>${ci?pct(ci.p):'—'}</strong>봇 승률<i class="${label==='목표 안'?'ok':''}">${label}</i></div>
        <div class="rail"><div class="target" style="left:${scale(b.winRate[0])};width:${scale(b.winRate[1]-b.winRate[0])}"></div>
        ${ci?`<div class="range" style="left:${scale(ci.lo)};width:${scale(ci.hi-ci.lo)}"></div><div class="dot" style="left:${scale(ci.p)}"></div>`:''}</div>
        <div class="axis"><span>0%</span>${ci?'95% 구간 '+pct(ci.lo)+' – '+pct(ci.hi):'표본 확인 필요'}<span>100%</span></div>
        <small>${esc(verdict)}</small>
      </section>
      <section class="rules"><h3>플레이 규칙</h3>${c.rules.map(r=>'<p>'+esc(r)+'</p>').join('')}</section>
      <section class="watch"><h3>확인할 위험</h3>${c.risks.map(r=>'<p>'+esc(r)+'</p>').join('')}
      <h3>플레이에서 볼 것</h3><p>${esc(c.probe)}</p><small>${esc(player)}</small></section>
    </article>`;
  }).join('');
  const sources=[...refs.values()].map(r=>`<details><summary>${esc(r.name)} <span>${esc(r.game)}</span></summary>
    <p><a href="${esc(new URL(r.url).href)}" target="_blank" rel="noreferrer">출처 ↗</a>　${esc(r.fact)}</p>
    <p><b>선택</b>　${esc(r.choice)} ${esc(r.cost)}</p><p><b>가설</b>　${esc(r.hypothesis)}</p>
    <p><b>제외</b>　${esc(r.exclude)}</p></details>`).join('');
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(input.title)} · 기획 비교</title><style>
*{box-sizing:border-box}body{margin:0;background:#f4f1e9;color:#173633;font:15px/1.65 system-ui,'Malgun Gothic',sans-serif;word-break:keep-all;overflow-wrap:anywhere}
header{background:#123e40;color:#f9f5e7}main,.head{max-width:1250px;margin:auto;padding:32px 4%}.head{display:flex;gap:28px;justify-content:space-between;align-items:center}
.head div{max-width:770px}.head p{margin:0;color:#d8e7de}.head svg{width:200px;flex:none}h1{font-size:clamp(32px,5vw,54px);letter-spacing:-.05em;line-height:1.1;margin:14px 0}header b{color:#eab970;letter-spacing:2px;font-size:12px}
h2,h3,p{margin:0}h2{font-size:23px;line-height:1.35;letter-spacing:-.05em}h3{font-size:14px;margin:14px 0 6px;color:#136e65}
nav,.stat,.cap,.axis,.chips{display:flex;align-items:center;gap:8px}nav{justify-content:space-between;flex-wrap:wrap;margin-bottom:20px}
nav div{display:flex;gap:5px}button{border:1px solid #ccd5ce;background:transparent;color:inherit;border-radius:6px;padding:8px 14px;font:inherit;cursor:pointer}
button[aria-pressed=true]{background:#153f40;color:white}button:focus-visible,summary:focus-visible{outline:3px solid #d77942}
.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}article{display:flex;flex-direction:column;padding:24px;border:1px solid #deded4;border-radius:14px;background:#fffefa;box-shadow:0 4px 12px #172e2a06}
.cap{font-size:13px;color:#58716b;margin-bottom:20px}.cap b{display:grid;place-items:center;background:#e8e7db;color:#2e4947;width:29px;height:29px;border-radius:50%}
em,i{margin-left:auto;font-style:normal;font-size:12px}i{font-weight:700;color:#884619}i.ok{color:#0b6958}
.chips{margin:14px 0;flex-wrap:wrap}.chips span{padding:3px 10px;border-radius:4px;background:#e0f1ea;color:#105648;font-size:13px;font-weight:600}
.fork{flex:1;margin-bottom:20px}.meter{border-top:1px solid #dadfd7;border-bottom:1px solid #dadfd7;padding:16px 0}
.stat{color:#52695e;font-size:13px}.stat strong{color:#123e40;font-size:30px;letter-spacing:-1px;font-variant-numeric:tabular-nums}
.rail{position:relative;height:10px;border-radius:5px;background:#ebece5;margin:10px 0}
.target,.range,.dot{position:absolute}.target{height:16px;top:-3px;background:#9dd2bd;border-radius:3px}.range{top:3px;height:4px;background:#152f35}.dot{top:-2px;transform:translateX(-50%);height:14px;width:14px;border-radius:50%;background:#ed9044;border:2px solid #153f40}
.axis{justify-content:space-between;margin:0 0 8px;font-size:12px;color:#4b625b}small,footer{color:#52635f;font-size:13px}
article p+p{margin-top:9px}section:not(.meter){font-size:14px}footer{margin-top:24px;padding-top:18px}details{border-top:1px solid #ced4c9;padding:12px 0}summary{cursor:pointer;font-weight:bold}summary span{margin-left:10px;color:#52665e;font-weight:400}details p{margin:8px 0}a{color:#00675c}
body[data-mode=rules] .watch,body[data-mode=watch] .rules{display:none}.sources{margin:30px 0 10px}.notice{margin-bottom:22px;font-size:14px;color:#4e6259}
@media(max-width:860px){.grid{grid-template-columns:1fr}.head svg{display:none}.head,main{padding:24px 5%}article{padding:20px}button{padding:7px 12px}}
@media print{nav div,.head svg{display:none}body[data-mode] .grid section{display:block}article{break-inside:avoid}}
</style><header><div class="head"><div><b>기획 비교　/　${p.synthetic?'합성 예제':'검토용'}　/　${esc(p.study)}</b>
<h1>${esc(input.title)}</h1><p>${esc(input.premise)}</p></div>
<svg viewBox="0 0 220 110" aria-hidden="true" fill="none" stroke="#94c5b4" stroke-width="1.7"><path d="M8 91Q105 84 48 51T124 42L194 20" stroke-dasharray="5 5"/><g fill="#edb86d" stroke="none"><circle cx="9" cy="91" r="5"/><circle cx="57" cy="77" r="5"/><circle cx="124" cy="42" r="5"/><circle cx="194" cy="20" r="7"/></g><path d="M121 88l79-31-37 45-11-19zM152 83l48-26" stroke="#f7e6bb" stroke-width="2"/></svg></div></header>
<main><nav><b>어떤 선택이 달라질까?</b><div>${['규칙','관찰','전체'].map((label,i)=>`<button data-view="${['rules','watch','all'][i]}" aria-pressed="${i===0}">${label}</button>`).join('')}</div></nav>
<p class="notice">${esc(p.question)}<br>목표 구간(녹색) ${pct(b.winRate[0])} – ${pct(b.winRate[1])} · 각 ${b.runs}판 · 시드 ${b.seed} · ${esc(b.policy)}</p>
<div class="grid">${articles}</div><footer>기준안에서 한 규칙을 빼고 하나를 더했습니다. 결과는 조합 전체의 차이입니다. 봇 승률로 재미를 판정하지 않습니다.</footer>
<h2 class="sources">참고한 게임과 해석</h2>${sources}</main>
<script>
const buttons=document.querySelectorAll('button[data-view]');
for(const button of buttons) button.onclick=()=>{
  document.body.dataset.mode=button.dataset.view;
  for(const b of buttons)b.setAttribute('aria-pressed',String(b===button));
};
buttons[0].click();
</script></html>`;
}
