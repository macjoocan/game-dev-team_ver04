// Frames are ordered by clip time. The caller supplies the game's actual
// collision function and target shape. One attack against one target.
export function firstBladeContact(frames, active, shape, intersect) {
  if (!Array.isArray(active) || active.length!==2 || !active.every(Number.isFinite) || active[0]>active[1])
    throw new Error('유효한 공격 판정 구간이 필요합니다.');
  let previous=null, lastTime=-Infinity;
  for(const row of frames) {
    if (!Number.isFinite(row.clipTime) || row.clipTime<=lastTime) throw new Error('클립 표본 시간이 증가해야 합니다.');
    lastTime=row.clipTime;
    if(row.clipTime<active[0]-1e-8 || row.clipTime>active[1]+1e-8){previous=null;continue;}
    const hit=intersect(previous??row.blade,row.blade,shape);
    if(hit) return {frame:row.frame,clipTime:row.clipTime,gameTime:row.gameTime,point:hit.point.toArray()};
    previous=row.blade;
  }
  return null;
}
