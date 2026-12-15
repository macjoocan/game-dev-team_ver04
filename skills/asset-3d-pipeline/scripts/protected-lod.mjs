/** Protected character LOD. Optional dependency: meshoptimizer 1.3.0 (MIT).
 * node protected-lod.mjs in.glb new.glb --ratio .8 [--blend .10] [--meshopt path/to/meshopt_simplifier.js]
 * Only packed, dedicated views in indexed, single-skin binary glTF are rewritten.
 * Unsupported layouts fail before writing. Animations, materials and other views stay intact.
 */
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {createHash} from 'node:crypto';
const check=(ok,msg)=>{if(!ok) throw Error(msg)};
const names=/head|neck|face|eye|jaw|hand|wrist|finger|thumb|index|middle|pinky|little|ring|ankle|toe|foot/i;
const size={SCALAR:1,VEC2:2,VEC3:3,VEC4:4};
const kinds={5120:Int8Array,5121:Uint8Array,5122:Int16Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array};
const hash=b=>createHash('sha256').update(b).digest('hex');

export function locks(position,joints,weights,bones,indices,blend=.10){
  const count=position.length/3, locked=new Uint8Array(count), at=new Map();
  const reasons={seam:0,anatomy:0,blend:0,boundary:0};
  const mark=(i,key)=>{if(!locked[i]){locked[i]=1;reasons[key]++}};
  for(let i=0;i<count;i++){
    const key=position.subarray(i*3,i*3+3).join(',');
    if(at.has(key)){mark(i,'seam');mark(at.get(key),'seam')}
    else at.set(key,i);
  }
  for(let i=0;i<count;i++){
    let strong=0, largest=0, total=0;
    for(let k=i*4;k<i*4+4;k++){
      const w=weights[k], name=bones[joints[k]];
      check(Number.isFinite(w)&&w>=0&&(!w||name!==undefined),'Invalid weights or joint');
      total+=w;largest=Math.max(largest,w);
      if(w>=.05&&names.test(name))strong++;
    }
    check(Math.abs(total-1)<.005,'Unnormalized skin');
    if(strong)mark(i,'anatomy');
    else if(1-largest>=blend)mark(i,'blend');
  }
  const edge=new Map();
  for(let i=0;i<indices.length;i++){
    const a=indices[i],b=indices[i%3===2?i-2:i+1], key=Math.min(a,b)*count+Math.max(a,b);
    check(a<count,'Bad triangle index');
    edge.set(key,(edge.get(key)||0)+1);
  }
  for(const [key,n] of edge)if(n!==2){mark(Math.floor(key/count),'boundary');mark(key%count,'boundary')}
  return {locked,reasons};
}

function unpack(bytes){
  check(bytes.toString('ascii',0,4)==='glTF'&&bytes.readUInt32LE(4)===2&&bytes.readUInt32LE(8)===bytes.length,'Expected GLB 2');
  const end=20+bytes.readUInt32LE(12);
  check(bytes.readUInt32LE(16)===0x4e4f534a&&bytes.readUInt32LE(end+4)===0x004e4942&&end+8+bytes.readUInt32LE(end)===bytes.length,'Expected JSON and BIN');
  const d=JSON.parse(bytes.subarray(20,end).toString()),bin=bytes.subarray(end+8);
  check(d.buffers.length===1&&!d.buffers[0].uri&&!(d.extensionsUsed||[]).some(s=>/meshopt|draco/i.test(s)),'Expected embedded uncompressed data');
  check(d.accessors.every(a=>!a.sparse),'Sparse accessors not supported');
  const chunks=d.bufferViews.map(v=>{
    const off=v.byteOffset||0;
    check(v.buffer===0&&off+v.byteLength<=bin.length,'Invalid view');
    return bin.subarray(off,off+v.byteLength);
  });
  return {d,chunks};
}
function pack(d,chunks){
  const buffers=[];let len=0;
  for(const [i,chunk] of chunks.entries()){
    Object.assign(d.bufferViews[i],{byteOffset:len,byteLength:chunk.length});
    const pad=Buffer.alloc((4-chunk.length%4)%4);
    buffers.push(chunk,pad);len+=chunk.length+pad.length;
  }
  d.buffers[0].byteLength=len;
  const json=Buffer.from(JSON.stringify(d)),pad=Buffer.alloc((4-json.length%4)%4,32);
  const header=Buffer.alloc(20),bh=Buffer.alloc(8);
  const n=json.length+pad.length;
  [0x46546c67,2,28+n+len,n,0x4e4f534a].forEach((v,i)=>header.writeUInt32LE(v,4*i));
  bh.writeUInt32LE(len);bh.writeUInt32LE(0x004e4942,4);
  return Buffer.concat([header,json,pad,bh,...buffers]);
}
export function optimize(input,api,ratio=.8,blend=.10){
  check(ratio>0&&ratio<1&&blend>0&&blend<=1,'Expected 0 < ratio < 1, 0 < blend <= 1');
  const {d,chunks}=unpack(input);
  const nodes=d.nodes.filter(n=>n.skin!=null),n=nodes[0];
  check(nodes.length===1&&d.meshes[n.mesh].primitives.length===1,'Expected one skinned primitive');
  const prim=d.meshes[n.mesh].primitives[0];
  check((prim.mode??4)===4&&prim.indices!=null&&!prim.targets&&!prim.extensions&&prim.attributes.JOINTS_1==null&&prim.attributes.WEIGHTS_1==null,'Unsupported primitive');
  const refs=d.meshes.flatMap(m=>m.primitives.flatMap(p=>[p.indices,...Object.values(p.attributes),...(p.targets||[]).flatMap(t=>Object.values(t))]));
  refs.push(...(d.animations||[]).flatMap(a=>a.samplers.flatMap(s=>[s.input,s.output])),...d.skins.map(s=>s.inverseBindMatrices));
  function get(id){
    const a=d.accessors[id],v=d.bufferViews[a.bufferView],T=kinds[a.componentType],width=size[a.type],c=chunks[a.bufferView];
    check(refs.filter(x=>x===id).length===1&&d.accessors.filter(x=>x.bufferView===a.bufferView).length===1&&!(d.images||[]).some(x=>x.bufferView===a.bufferView),'Shared accessor or view');
    check(!a.byteOffset&&!v.byteStride&&T&&width&&c.length===a.count*width*T.BYTES_PER_ELEMENT,'Expected tightly packed view');
    return {a,width,values:new T(c.buffer,c.byteOffset,a.count*width)};
  }
  const attrs=Object.fromEntries(Object.entries(prim.attributes).map(([k,id])=>[k,get(id)]));
  const {POSITION:pos,NORMAL:norm,TEXCOORD_0:uv,JOINTS_0:j,WEIGHTS_0:w}=attrs;
  const ind=get(prim.indices),idx=Uint32Array.from(ind.values);
  check(pos?.width===3&&pos.values instanceof Float32Array&&norm?.width===3&&norm.values instanceof Float32Array&&w?.width===4&&w.values instanceof Float32Array&&j?.width===4&&(!uv||uv.width===2&&uv.values instanceof Float32Array)&&idx.length%3===0&&Object.values(attrs).every(x=>x.a.count===pos.a.count),'Expected Float32 positions, normals, weights and optional UV');
  const bones=d.skins[n.skin].joints.map(i=>d.nodes[i].name||'');
  check(bones.some(s=>names.test(s)),'Cannot identify protected joints');
  const {locked,reasons}=locks(pos.values,j.values,w.values,bones,idx,blend);
  const weights=uv?[.15,.15,.15,.4,.4]:[.15,.15,.15],stride=weights.length;
  const features=new Float32Array(pos.a.count*stride);
  for(let i=0;i<pos.a.count;i++){
    features.set(norm.values.subarray(i*3,i*3+3),i*stride);
    if(uv)features.set(uv.values.subarray(i*2,i*2+2),i*stride+3);
  }
  const [indices,error]=api.simplifyWithAttributes(idx,pos.values,3,features,stride,weights,locked,3*Math.max(1,Math.floor(idx.length/3*ratio)),.02,['LockBorder','PreserveFolds']);
  check(indices.length&&indices.length%3===0&&indices.length<idx.length,'No reduction within protection limits');
  const keep=[...new Set(indices)].sort((a,b)=>a-b),remap=new Map(keep.map((v,i)=>[v,i]));
  const used=new Set(idx);
  check(keep.every(i=>used.has(i))&&locked.every((v,i)=>!v||!used.has(i)||remap.has(i)),'Protected vertex lost');
  function replace({a,width},values){
    a.count=values.length/width;
    chunks[a.bufferView]=Buffer.from(values.buffer,values.byteOffset,values.byteLength);
    for(const field of ['min','max'])if(a[field]){
      const low=field==='min',bound=Array(width).fill(low?Infinity:-Infinity);
      values.forEach((v,i)=>bound[i%width]=(low?Math.min:Math.max)(v,bound[i%width]));
      a[field]=bound;
    }
  }
  for(const attr of Object.values(attrs)){
    const {width,values}=attr,rows=new values.constructor(keep.length*width);
    keep.forEach((i,k)=>rows.set(values.subarray(i*width,i*width+width),k*width));
    replace(attr,rows);
  }
  replace(ind,ind.values.constructor.from(indices,i=>remap.get(i)));
  const output=pack(d,chunks);
  return {output,report:{ratio,blend,reasons,protectedUsed:[...used].filter(i=>locked[i]).length,vertices:[locked.length,keep.length],triangles:[idx.length/3,indices.length/3],error,clips:d.animations?.length||0,bytes:[input.length,output.length],sha256:[hash(input),hash(output)]}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const {positionals:[src,dst],values}=parseArgs({allowPositionals:true,options:{meshopt:{type:'string'},ratio:{type:'string'},blend:{type:'string'}}});
    check(src&&dst,'Usage: protected-lod.mjs input.glb new.glb --ratio .8 [--blend .10] [--meshopt module.js]');
    const {MeshoptSimplifier:api}=await import(values.meshopt?pathToFileURL(values.meshopt).href:'meshoptimizer');
    await api.ready;
    const {output,report}=optimize(fs.readFileSync(src),api,Number(values.ratio??.8),Number(values.blend??.10));
    fs.writeFileSync(dst,output,{flag:'wx'});
    console.log(JSON.stringify(report,null,2));
  }catch(e){console.error(e.message);process.exitCode=3}
}
