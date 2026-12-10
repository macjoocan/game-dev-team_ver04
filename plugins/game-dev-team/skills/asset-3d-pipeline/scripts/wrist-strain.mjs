// Three.js SkinnedMesh API. Measure both rigs on the very same indexed edges.
// Ratios use each edge's length in the neutral mesh. They are observations.
function skinMeshes(root) {
  const result = new Map();
  function visit(node, path) {
    if (node.isSkinnedMesh) result.set(path, node);
    node.children.forEach((child, index) => visit(child, path + '/' + index));
  }
  visit(root, '');
  return result;
}

function dominantBones(mesh) {
  const { skinWeight, skinIndex } = mesh.geometry.attributes;
  if (!skinWeight || !skinIndex) throw new Error('스킨 가중치나 관절 번호가 없습니다.');
  return Array.from({ length: skinWeight.count }, (_, vertex) => {
    let max = 0, name = null;
    for (let slot = 0; slot < skinWeight.itemSize; slot++) {
      const w = skinWeight.getComponent(vertex, slot);
      if (w > max) {
        max = w;
        name = mesh.skeleton.bones[skinIndex.getComponent(vertex, slot)]?.name;
      }
    }
    return name;
  });
}

export function wristReference(root, forearm, hand) {
  if (!forearm || !hand || forearm === hand) throw new Error('서로 다른 아래팔과 손 뼈를 지정하세요.');
  const parts = [];
  for (const [path, mesh] of skinMeshes(root)) {
    const bones = dominantBones(mesh);
    if (!bones.includes(forearm) || !bones.includes(hand)) continue;
    const { index, attributes: { position } } = mesh.geometry;
    if (!index) throw new Error('손목 메시의 공유 모서리를 확인할 인덱스가 없습니다.');
    const edges = [], seen = new Set();
    const aPos = mesh.position.clone(), bPos = aPos.clone();
    for (let i = 0; i < index.count; i += 3) {
      for (let j = 0; j < 3; j++) {
        const u = index.getX(i+j), v = index.getX(i+(j+1)%3);
        if (!(bones[u] === forearm && bones[v] === hand || bones[v] === forearm && bones[u] === hand)) continue;
        const a = Math.min(u,v), b = Math.max(u,v), key = a + ',' + b;
        if (seen.has(key)) continue;
        seen.add(key);
        const length = aPos.fromBufferAttribute(position,a).distanceTo(bPos.fromBufferAttribute(position,b));
        if (length > 1e-7) edges.push({ a, b, length });
      }
    }
    if (edges.length) parts.push({ path, mesh, edges });
  }
  if (!parts.length) throw new Error('지정한 두 관절 사이에서 측정할 메시 선분을 찾지 못했습니다.');
  return { forearm, hand, parts, edgeCount: parts.reduce((n,p) => n+p.edges.length,0) };
}

function sameAttribute(a, b) {
  if (!a || !b || a.count !== b.count || a.itemSize !== b.itemSize) return false;
  if (a === b) return true;
  for (let i=0; i<a.count; i++) {
    for (let j=0; j<a.itemSize; j++) if (a.getComponent(i,j) !== b.getComponent(i,j)) return false;
  }
  return true;
}

function percentile(sorted, fraction) {
  const at = (sorted.length-1)*fraction;
  const left = Math.floor(at);
  return sorted[left] + (sorted[Math.ceil(at)]-sorted[left])*(at-left);
}

export function bindWristProbe(root, ref) {
  const meshes = skinMeshes(root);
  const parts = ref.parts.map(({ path, mesh: original, edges }) => {
    const mesh = meshes.get(path);
    if (!mesh || !mesh.skeleton.getBoneByName(ref.forearm) || !mesh.skeleton.getBoneByName(ref.hand) ||
        !sameAttribute(original.geometry.index,mesh.geometry.index) ||
        !sameAttribute(original.geometry.attributes.position,mesh.geometry.attributes.position)) {
      throw new Error('후보의 손목 뼈, 기본 정점 또는 삼각형 순서가 원본과 달라 같은 선분을 비교할 수 없습니다.');
    }
    const points = new Map();
    for (const {a,b} of edges) {
      if (!points.has(a)) points.set(a,mesh.position.clone());
      if (!points.has(b)) points.set(b,mesh.position.clone());
    }
    return { mesh, edges, points };
  });
  return function sample() {
    root.parent?.updateWorldMatrix(true,false);
    root.updateMatrixWorld(true);
    const ratios = [];
    for (const { mesh,edges,points } of parts) {
      mesh.skeleton.update();
      for (const [vertex,point] of points) mesh.getVertexPosition(vertex,point);
      for (const {a,b,length} of edges) ratios.push(points.get(a).distanceTo(points.get(b))/length);
    }
    if (!ratios.every(Number.isFinite)) throw new Error('손목 메시에서 유효한 길이를 읽지 못했습니다.');
    ratios.sort((a,b)=>a-b);
    return { p01:percentile(ratios,.01), p50:percentile(ratios,.50), p99:percentile(ratios,.99) };
  };
}
