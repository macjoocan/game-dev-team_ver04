// Geometry-only helpers shared with the Three.js inspector. Distances are in metres.
export function topology(points,indices){
  const groups=[],byPosition=new Map(),of=[],adj=[],edges=[],seen=new Set();
  points.forEach((v,i)=>{
    const key=v.toArray().join(',');
    if(!byPosition.has(key)){
      byPosition.set(key,groups.length);groups.push([]);adj.push(new Set());
    }
    of[i]=byPosition.get(key);groups[of[i]].push(i);
  });
  for(let k=0;k<indices.length;k++){
    let a=indices[k],b=indices[k%3===2?k-2:k+1];
    if(a>b)[a,b]=[b,a];
    const key=a*points.length+b;
    if(seen.has(key)||a===b)continue;
    seen.add(key);
    edges.push([a,b,points[a].distanceTo(points[b])*1000]);
    if(of[a]!==of[b]){adj[of[a]].add(of[b]);adj[of[b]].add(of[a]);}
  }
  return {edges,groups,of,adj,seams:groups.filter(g=>g.length>1)};
}

export function strain(points,top,heat){
  let gap=0,stretch=0,split=null,peak=null;
  for(const g of top.seams)for(let i=1;i<g.length;i++)for(let j=0;j<i;j++){
    const a=g[i],b=g[j],d=points[a].distanceTo(points[b])*1000;
    if(d>gap){gap=d;split=[b,a];}
    heat[a]=Math.max(heat[a],d);heat[b]=Math.max(heat[b],d);
  }
  for(const [a,b,len] of top.edges){
    const d=points[a].distanceTo(points[b])*1000-len;
    if(!Number.isFinite(d))throw Error('Non-finite geometry');
    if(d>stretch){stretch=d;peak={a,b,restMm:len,posedMm:len+d};}
    heat[a]=Math.max(heat[a],d);heat[b]=Math.max(heat[b],d);
  }
  return {gap,stretch,split,peak};
}

function blend(rows){
  const sums=new Map();
  for(const [row,amount] of rows)for(const [bone,w] of row){
    if(w>0)sums.set(bone,(sums.get(bone)||0)+amount*w);
  }
  const best=[...sums].filter(([,w])=>w>0).sort((a,b)=>b[1]-a[1]||a[0]-b[0]).slice(0,4);
  const total=best.reduce((s,[,w])=>s+w,0);
  if(!(total>0))throw Error('Empty skin weights');
  return best.map(([id,w])=>[id,w/total]);
}

// Surface neighbours only. No distance brush across fingers or adjacent clothing.
// Collapse UV copies for the solve, never for rendering. Detached layers that
// merely touch at one point do not share a neighbouring edge and are excluded.
export function relax(top,weights,heat,locked,{threshold,passes,strength}){
  const {groups,adj,of,edges}=top;
  const connected=weights.map(()=>new Set());
  for(const [a,b] of edges){connected[a].add(of[b]);connected[b].add(of[a]);}
  const blocked=groups.map(g=>g.some(i=>locked[i])||g.some(i=>g.length>1&&
    !g.some(j=>j!==i&&[...connected[i]].some(k=>connected[j].has(k)))));
  const mask=groups.map((g,i)=>blocked[i]?0:Math.min(1,Math.max(...g.map(v=>heat[v]))/threshold));
  const eligible=mask.map((v,i)=>v===1||v>0.35&&[...adj[i]].some(j=>mask[j]===1));
  let field=groups.map(g=>blend(g.map(i=>[weights[i],1])));
  for(let pass=0;pass<passes;pass++){
    const previous=field;
    field=previous.map((row,i)=>{
      if(!eligible[i])return row;
      const neighbours=[...adj[i]].filter(j=>!blocked[j]);
      if(!neighbours.length)return row;
      const rate=mask[i]*strength;
      return blend([[row,1-rate],...neighbours.map(j=>[previous[j],rate/neighbours.length])]);
    });
  }
  return weights.map((row,i)=>eligible[of[i]]?field[of[i]]:row);
}
