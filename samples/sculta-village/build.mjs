import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const {buildSync}=createRequire(import.meta.url)('../../.art-tools/sculta-village/node_modules/esbuild');
globalThis.FileReader=class{
 readAsArrayBuffer(blob){blob.arrayBuffer().then(b=>{this.result=b;this.onloadend()})}
};
const src={},loader=new GLTFLoader(),scene=new T.Scene(),V=T.Vector3,pi=Math.PI,tau=2*pi,sin=Math.sin,cos=Math.cos;
for(const name of ['lamp','factory','crate','crystal']){
 let b=fs.readFileSync('../sculta-lab/models/'+name+'.glb');
 const gltf=await loader.parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'');
 src[name]=[];gltf.scene.traverse(o=>{if(o.isMesh)src[name].push(o)});
}
let seed=73371;function r(){seed=seed*16807%2147483647;return seed/2147483647}
const choose=a=>a[Math.floor(r()*a.length)],cache={},groups={},lights=[],smoke=[],halos=[],shadows=[],instances=[];
const mat=new T.MeshStandardMaterial({name:'Harbor_stone',vertexColors:true,roughness:.86}),lit=new T.MeshBasicMaterial({name:'Harbor_light',vertexColors:true});
let zone='Quay',base=new T.Matrix4();
const matrix=(x,y,z,a=0,b=0,c=0,w=1,h=1,d=1)=>new T.Matrix4().compose(new V(x,y,z),new T.Quaternion().setFromEuler(new T.Euler(a,b,c,'YXZ')),new V(w,h,d));
function at(x,y,z,ang,s,fn){const old=base;base=old.clone().multiply(matrix(x,y,z,0,ang,0,s,s,s));fn();base=old}
function world(x,y,z){return new V(x,y,z).applyMatrix4(base).toArray()}
function glow(x,y,z,size=1.8,color=0xff9538,opacity=.5){halos.push([...world(x,y,z),size,color,opacity])}
function light(x,y,z,radius=3,power=1,cold=false){lights.push([...world(x,y,z),radius,power,cold])}
function shade(x,y,z,w,d=w){shadows.push([...world(x,y+.019,z),w,d])}
const iron=0x2a3744,brass=0xe9a452,wood=0x8e4d31,beamC=0x543336,trim=0xefe1ba,blue=0x35607a,slate=0x657783,amber=0xffb645;
function add(geo,col,m,bright=false){
 const k=zone+(bright?'_Ember':'');
 const chunk=groups[k]??={p:[],n:[],c:[],i:[],bright};
 const offset=chunk.p.length/3,v=new V(),trans=base.clone().multiply(m),norm=new T.Matrix3().getNormalMatrix(trans);
 const {position:p,normal:n}=geo.attributes;
 const color=col.isColor?col:new T.Color(col);
 for(let i=0;i<p.count;i++){
   v.fromBufferAttribute(p,i).applyMatrix4(trans);chunk.p.push(v.x,v.y,v.z);
   v.fromBufferAttribute(n,i).applyNormalMatrix(norm);chunk.n.push(v.x,v.y,v.z);
   chunk.c.push(color.r,color.g,color.b);
 }
 if(geo.index)for(const i of geo.index.array)chunk.i.push(offset+i);
 else for(let i=0;i<p.count;i++)chunk.i.push(offset+i);
}
const cube=new T.BoxGeometry();
function box(col,x,y,z,w,h,d,rx=0,ry=0,rz=0,bright=false){add(cube,col,matrix(x,y,z,rx,ry,rz,w,h,d),bright)}
function hard(g){const t=g.toNonIndexed();t.computeVertexNormals();return t}
function cyl(col,x,y,z,r,h,n=12,top=r,rx=0,rot=0,bright=false){
 const k=[n,top/r].join('/');
 add(cache[k]??=hard(new T.CylinderGeometry(top/r,1,1,n)),col,matrix(x,y,z,rx,rot,0,r,h,r),bright);
}
function rock(col,x,y,z,w,h=w,d=w,hot=false){
 add(cache.rock??=new T.DodecahedronGeometry(1,0),col,matrix(x,y,z,.15*r(),r()*tau,r()*.22,w,h,d),hot)
}
function beam(col,a,b,w,d=w){
 const A=new V(...a),B=new V(...b),delta=B.clone().sub(A);
 add(cube,col,new T.Matrix4().compose(A.lerp(B,.5),new T.Quaternion().setFromUnitVectors(new V(0,1,0),delta.clone().normalize()),new V(w,delta.length(),d)))
}
function asset(name,x,y,z,rot,s,palette={}){
 instances.push({name,position:world(x,y,z),rot,s});
 for(const obj of src[name]){
   const key=obj.material.name.slice(3);
   const hot={amber:0xffae43,fire:0xffdf84,sky:0x358a9c,cyan:0x0798b4,ice:0x73ffff,crystal:0x106897};
   add(obj.geometry,palette[key]??hot[key]??obj.material.color,matrix(x,y,z,0,rot,0,s,s,s),key in hot);
 }
}
function lamp(x,y,z,angle,s=.86){
 asset('lamp',x,y,z,angle,s);const u=x+.82*s*cos(angle),v=z-.82*s*sin(angle);
 glow(u,y+2.16*s,v,2.5,0xff9438,.83);light(u,y+1.45*s,v,3.6,1.52);shade(x,y,z,1.25);
}
function crate(x,y,z,s=.7,rot=0){asset('crate',x,y,z,rot,s);shade(x,y,z,2.1*s)}
function stack(x,y,z){crate(x,y,z,.72,.15);crate(x+.96,y,z+.1,.64,-.1);crate(x,y+.84,z,.57,-.18)}
function tree(x,y,z,h,pine=true){
 shade(x,y,z,h*.92);cyl(wood,x,y+.24*h,z,.044*h,h*.48,7,.031*h);
 const green=choose([[0x123f46,0x196055,0x339172],[0x173448,0x20536a,0x378484],[0x10444a,0x146664,0x2d8075]]);
 if(pine)for(let i=0;i<3;i++)cyl(green[i],x,y+h*(.404+i*.197),z,h*(.253-.042*i),h*(.48-.023*i),8,0,0,r());
 else for(let i=0;i<5;i++)rock(green[Math.floor(i/2)],x+sin(i*1.56)*h*.17,y+h*(.53+i*.067),z+cos(i*1.56)*h*.18,h*.285,h*.294,h*.29);
}
function barrel(x,y,z){cyl(wood,x,y+.4,z,.34,.8,10);for(let i of [.1,.68,.8])cyl(iron,x,y+i,z,.353,.06,10);cyl(0xb57541,x,y+.84,z,.27,.02,10)}
// Seawall and cobbled streets. Three terraces leave the road to the square open.
function block(x,z,w,d,y,col=0x46515c){
 box(0x273640,x,y-1.2,z,w,2.26,d);box(col,x,y-.11,z,w,.21,d);
 const nx=Math.round(w/1.3),nz=Math.round(d/.84),sx=w/nx,sz=d/nz;
 for(let j=0;j<nz;j++)for(let i=0;i<nx+(j%2);i++){
  const strip=j%2&&(i===0||i===nx);
  const u=x-w/2+(i+.5-.5*(j%2))*sx+(strip?(i===0?.25:-.25)*sx:0);
  box(choose([0x77777b,0x646a76,0x696f78,0x71747c,0x646878]),u,y-.04+r()*.008,z-d/2+(j+.5)*sz,sx*(strip?.5:1)-.029,.079,sz-.031)
 }
 for(const side of [-1,1]){
   for(let i=0;i<nx;i++)box(slate,x-w/2+(i+.5)*sx,y-.24,z+side*d*.5,sx-.03,.39,.19);
   for(let j=0;j<nz;j++)box(slate,x+side*w*.5,y-.22,z-d/2+(j+.5)*sz,.19,.4,sz-.027)
 }
}
block(0,.8,25,10.4,0);block(0,-6.8,22,4.8,1.35);block(-4.5,7,10,2,0);block(8,6.78,6,1.56,0);
for(let i=0;i<8;i++)box(0x939192,-1.35,(i+1)*.084375,-2.15-i*.303,3.86,(i+1)*.16875,.311);
for(let side of [-1,1]){
 for(let i=0;i<8;i++)box(0x3d4d60,-1.35+side*2,(i+1)*.084375+.1,-2.15-i*.303,.24,(i+1)*.16875+.2,.31);
 for(let i=0;i<6;i++)box(0x8b7971,side*4.3+(side>0?1:-1)*i*1.28,1,-4.35,1.23,.47,.25);
}
for(let i=0;i<160;i++){
 const a=i*tau/160, x=13*cos(a)+r()*.86,z=9.35*sin(a)+r()*.64;
 if((z>4&&Math.abs(x)<10)||Math.abs(x)>12.3&&Math.abs(z)<5)continue;
 rock(choose([0x344553,0x4a5464,0x405061]),x,-.93,z,.45+r(),.45+r()*1.47,.5+r());
}
function pane(x,y,z,w,h,lit=true){
 box(iron,x,y,z,w+.16,h+.2,.13);
 box(lit?choose([0xffaf45,0xffc968,0xff9239]):0x305b6b,x,y,z+.072,w,h,.06,0,0,0,lit);
 box(beamC,x,y,z+.117,.062,h,.058);box(beamC,x,y+.12*h,z+.119,w,.06,.049);
 box(wood,x,y-h/2-.08,z+.08,w+.22,.105,.31);
 if(lit)glow(x,y,z+.2,1.88,0xff8830,.36)
}
function workshop(x,y,z,a,s,palette){
 zone='Workshop_'+instances.length;asset('factory',x,y,z,a,s,palette);
 at(x,y,z,a,s,()=>{light(.1,1.44,2.19,3.65,1.28);glow(-.39,2.1,1.91,2);glow(0,2.91,1.77,2.8);glow(1.17,1.55,1.78,1.7);smoke.push(world(-1.32,5.71,-.59))});
 shade(x,y,z,6.8*s,5.4*s);
}
workshop(-7.05,1.35,-6.69,0,1.08,{});workshop(9.68,0,-1.39,-pi/2,.99,{blue:0x496f71,clay:0x9d5131,sky:0xf5943c});
function house(x,y,z,a,s,roof,wall,awning){
 zone='House_'+x;shade(x,y,z,6*s,5*s);
 at(x,y,z,a,s,()=>{
 box(wall,0,1.84,0,3.92,3.68,3.35);
 for(let t of [.19,2,3.56])box(beamC,0,t,0,4.13,.194,3.55);
 for(const sign of [-1,1]){
  for(let t of [-1.91,-.66,.66,1.91])box(beamC,t,1.95,sign*1.69,.16,3.5,.15);
  at(0,0,0,sign>0?0:pi,1,()=>{
    for(let i of [-1.26,0,1.26])pane(i,2.78,1.725,.81,1.05,r()>.17);
    for(let i of [-1.26,1.26])pane(i,1.17,1.724,.86,.93);
    box(wood,0,1,1.75,1.09,1.88,.13);pane(0,1.4,1.83,.52,.52);
    rock(brass,.34,.81,1.87,.07);
  });
  at(0,0,0,sign*pi/2,1,()=>{
   for(let i of [-.75,.75])for(let t of [1.24,2.82])pane(i,t,1.978,.86,.99,r()>.29);
   for(let j=0;j<11;j++)box(wall,0,3.69+.127*j,1.9,3.35*(1-j/11),.14,.115);
   pane(0,4.13,2,.55,.55)
  });
  for(let i=0;i<6;i++)box(new T.Color(roof).multiplyScalar(.87+r()*.23),0,5.15-.288*i,sign*(.16+.35*i),4.54,.165,.52,sign*.69);
  for(let i of [-2.24,-1.18,0,1.18,2.24])box(iron,i,4.5,sign*1.05,.09,.125,2.78,sign*.69)
 }
 box(0x314352,0,5.36,0,4.66,.18,.18);
 box(0x834c43,1.3,5,-.76,.57,1.68,.56);box(iron,1.3,5.81,-.76,.68,.24,.66);smoke.push(world(1.3,5.9,-.76));
 for(let i=0;i<11;i++){
   const c=i%2?trim:awning;box(c,(i-5)*.36,2.1,2.09,.357,.119,.846,.31);box(c,(i-5)*.36,1.88,2.47,.356,.27,.085)
 }
 light(0,1.46,2.24,3,1.3);
 });
}
house(3.35,1.35,-6.66,0,1.03,0x246a73,0xc98e64,0xa82f36);
house(7.99,1.35,-6.58,0,.91,0x8c3835,0xb97b59,0x256660);
house(-9.73,0,-1.55,.43,.94,0x9d4640,0xd09672,0xc04937);
house(9.55,0,3.76,-1.28,.9,0x306379,0xda9f68,0xa1453e);
zone='Clock';
at(-1.35,1.35,-6.6,0,1,()=>{
 box(0x935442,0,3.36,0,3,6.72,2.92);
 for(let y of [.25,2.7,4.25,6.94])box(iron,0,y,0,3.42,.28,3.42);
 for(let i=0;i<4;i++)at(0,0,0,i*pi/2,1,()=>{
  box(0x244259,0,5.61,1.48,2.78,2.5,.17);
  for(let s of [-1,1]){
   box(iron,s*1.43,3.48,1.465,.19,6.84,.205);
   pane(s*.91,3.51,1.52,.439,.96);
  }
  box(beamC,0,1.25,1.5,1.55,2.47,.16);pane(0,1.9,1.62,.98,.61);
  cyl(brass,0,5.6,1.64,1.14,.17,32,1.14,pi/2);
  cyl(iron,0,5.6,1.75,1.038,.07,32,1.038,pi/2);
  cyl(0xffdb86,0,5.6,1.81,.928,.08,32,.928,pi/2,0,true);
  for(let j=0;j<12;j++)box(beamC,.81*sin(j*pi/6),5.6+.81*cos(j*pi/6),1.865,.058,.15,.032,0,0,-j*pi/6);
  beam(iron,[0,5.6,1.9],[-.44,5.87,1.9],.089);beam(iron,[0,5.6,1.906],[.53,6.06,1.906],.08);
  glow(0,5.6,2,4.6,0xff9c41,.31);
 });
 for(let i=0;i<4;i++)cyl(i%2?0x246273:0x30747b,0,7.34+i*.456,0,2.83-i*.54,.55,4,2.13-i*.54,0,pi/4);
 cyl(brass,0,9.11,0,.46,.15,8);cyl(iron,0,9.72,0,.18,1.36,8,.023);rock(0xffcb5c,0,10.3,0,.155,.155,.155,true);
 box(0xb74036,.68,9.9,0,1.29,.48,.06);box(brass,.51,9.9,.01,.28,.28,.09,0,0,pi/4)
});
zone='Square';
at(.18,0,1.44,0,1,()=>{
 cyl(iron,0,.039,0,2.62,.086,32);cyl(0xbe8d57,0,.094,0,2.49,.04,32);cyl(0x435267,0,.117,0,2.42,.036,32);
 for(let j=0;j<24;j++)at(0,0,0,j*tau/24,1,()=>{
   box(brass,0,.151,2.2,.155,.028,.155,0,pi/4);box(0xb89865,0,.15,1.87,.041,.027,.36)
 });
 cyl(slate,0,.21,0,1.56,.18,16);cyl(iron,0,.34,0,1.27,.16,16);cyl(brass,0,.45,0,1.17,.08,16);
 asset('crystal',0,.49,0,.16,1.72);glow(0,2.78,.1,6.7,0x19dfff,.68);light(0,1.4,0,5.6,2.4,true);
});
function stall(x,z,a,color){
 at(x,0,z,a,1,()=>{
 shade(0,0,0,5,3);
 box(wood,0,.52,0,3.3,1.04,1.35);
 for(let i=-5;i<=5;i++)box(i%2?0x874831:0x995035,i*.298,.54,.69,.28,.98,.056);
 for(let dy of [.126,.908])box(beamC,0,dy,.738,3.33,.119,.066);
 for(let i of [-1.53,1.53])box(beamC,i,.5,.73,.136,1,.106);
 box(iron,0,.58,.773,1.06,.548,.077);box(brass,0,.58,.814,.35,.35,.038,0,0,pi/4);box(color,0,.58,.846,.207,.207,.033,0,0,pi/4);box(0xd68846,0,1.05,0,3.42,.12,1.55);
 for(const i of [-1.55,1.55])for(const j of [-.58,.58])box(beamC,i,1.2,j,.12,2.4,.12);
 for(let i=-4;i<=4;i++){
 const c=i%2===0?color:trim;
 for(let s of [-1,1])box(c,i*.416,2.68,s*.61,.412,.127,1.44,s*.53);
 box(c,i*.416,2.196,1.22,.416,.395,.09);cyl(c,i*.416,1.99,1.22,.206,.09,12,.206,pi/2);
 for(let j=-1;j<=1;j++)rock(i<-1?0xd84424:i<2?0xfca332:0x68ae48,.337*i,1.24+r()*.085,j*.32,.169)
 }
 light(0,1.46,.77,2.94,2.04);
 for(let i of [-1,1]){rock(0xffce65,i*1.34,1.79,.87,.139,.19,.139,true);glow(i*1.34,1.79,.87,1.27)}
 })
}
zone='Market';stall(-6.54,2.58,.29,0xda4439);stall(-3.05,5.64,.07,0x1a827d);
stack(-8.68,0,4.52);barrel(-6.84,0,5.35);barrel(-6.11,0,5.66);stack(5.33,0,-1.87);
for(let [x,z,a,y=0] of [[-3.54,-4.61,pi,1.35],[.89,-4.61,0,1.35],[-4.33,-.67,pi],[-5.14,4.91,pi/2],[3.95,-1,.2],[4.44,4.18,pi],[10.68,6.55,pi],[-8.77,7.18,0],[.08,5.57,0],[6,-4.61,pi,1.35]])lamp(x,y,z,a);
function bunting(a,b,num,dip){
 let prev=a;
 for(let i=1;i<=num;i++){
  let f=i/num,[x,y,z]=a.map((t,j)=>t+(b[j]-t)*f-(j===1?4*f*(1-f)*dip:0));
  beam(iron,prev,[x,y,z],.036);prev=[x,y,z];if(i===num)break;
  if(i%2){rock(0xffdd8c,x,y-.09,z,.091,.139,.091,true);glow(x,y-.09,z,.95,0xff8e2f,.67)}
  else cyl(choose([0xc73f34,0xe6ae57,0x15938d]),x,y-.221,z,.01,.402,4,.208)
 }
}
bunting([-8.1,4.14,.22],[-3.7,4.78,-5.26],11,.79);bunting([1.71,5.18,-4.76],[7.76,3.92,.1],13,1.02);
zone='Grove';
for(let [x,y,z,h] of [[-10.37,1.35,-6.23,4],[-9.64,1.35,-8.2,5.7],[-4.15,1.35,-7.71,5.3],[.63,1.35,-8.24,4.6],[10.34,1.35,-6.22,4.84],[10.23,1.35,-8.28,3.7],[-11.4,0,2.28,4.2],[-10.37,0,3.8,3.3],[-11.67,0,-3.26,4.1],[11.78,0,1.65,4.2],[11.88,0,4.25,2.9],[-6.46,0,-2,3.08],[6.72,0,3.72,2.96],[-8.1,0,6.46,2.62],[3.02,0,-2.46,2.45]])tree(x,y,z,h,h>3.2);
for(let [x,y,z] of [[-11,0,4.92],[11.8,0,-2.57],[-5.44,0,-3.63],[2.18,0,-3.72],[11.83,0,5.26],[-9,0,6.31],[-6.48,0,.4],[5.98,0,3.28]]){
 for(let i=0;i<9;i++)rock(choose([0x3e8359,0x156555,0x6b944e]),x+r()*1.2-.6,y+.23,z+r()-.5,.26+r()*.25,.24+r()*.4,.34);
 for(let i=0;i<10;i++)rock(choose([0xed7542,0xfabc33,0xda5343]),x+r()*1.2-.6,y+.6,z+r()-.5,.09);
}
zone='Wharf';
function deck(x,z,w,len,y){
 const n=Math.round(len/.39);
 for(let j=0;j<n;j++)box(choose([0xa66b45,0x8d5234,0xaf7547]),x,y-.105,z-len/2+(j+.5)*len/n,w,.21,len/n-.022);
 for(let s of [-1,1])for(let j=-1;j<=1;j++){
 const u=x+s*(w/2-.18),v=z+j*(len/2-.23);
 cyl(wood,u,y-.56,v,.163,2.02,9);cyl(brass,u,y+.357,v,.171,.089,9);
 }
}
deck(3.02,8.41,3.32,4.94,-.13);deck(5.9,10.09,3.3,1.58,-.13);
crate(2.12,-.13,7.17,.71);crate(2.12,.697,7.17,.56,-.19);barrel(3.91,-.13,9.84);lamp(1.89,-.13,10.28,0,.73);
for(const [x,z,n] of [[-4.84,7.91,7],[8.17,7.5,5],[-11,5.98,3],[2.82,5.94,0]]){
 for(let i=0;i<n;i++){
  let a=x+(i-(n-1)/2)*1.39;box(iron,a,.4,z,.13,.83,.13);box(brass,a,.84,z,.23,.103,.23);
  if(i>0)for(const y of [.25,.64])box(iron,a-.695,y,z,1.4,.077,.08);
 }
}
zone='Boat';
at(-2.66,-1,10.15,-.25,1,()=>{
 for(let i=-5;i<=5;i++){let width=1.84-.043*i*i;box(wood,i*.449,.08,0,.456,.28,width);
 for(let s of [-1,1])box(i%2?0x4c8283:0x2d6c71,i*.449,.29,s*width/2,.558,.54,.12,0,s*.095*i);
 }
 for(let side of [-1,1]){box(wood,side*2.398,.276,0,.15,.54,.831);box(brass,side*2.398,.559,0,.16,.056,.81)}
 for(let i of [-1.53,0,1.53])box(0xc58d56,i,.39,0,.31,.098,1.33);
 crate(-.77,.22,.05,.54);cyl(wood,1.65,1.22,0,.063,2.23,8);
 beam(beamC,[1.65,2.24,0],[1,2.24,0],.081);cyl(0xffb643,1.12,1.93,0,.205,.47,8,.157,0,0,true);glow(1.12,1.93,0,2.57);light(1.12,1.93,0,3.2,1.43)
});
zone='Villagers';
function citizen(x,y,z,a,s,coat,hat,scarf,style=0){
 const skin=0xffbb85,hair=style===1?0xdcc494:0x4a2826;
 shade(x,y,z,1.22);
 at(x,y,z,a,s,()=>{
  for(const side of [-1,1]){
   const t=side*.145;
   box(iron,t,.288,0,.19,.38,.207);
   box(beamC,t,.12,.044,.218,.24,.33);
   const hand=[side*.343,.64+((style===2&&side===1)?.34:0),.146+(style===2?.18:0)];
   beam(coat,[side*.216,.987,0],hand,.169);rock(skin,...hand,.11);
  }
  cyl(coat,0,.761,0,.348,.637,9,.24);cyl(beamC,0,.74,0,.304,.09,9);
  box(brass,0,.735,.307,.104,.082,.04);
  cyl(scarf,0,1.061,0,.298,.164,10);box(scarf,.135,.952,.27,.12,.29,.066,0,0,.21);
  rock(skin,0,1.36,.031,.324,.344,.321);
  rock(hair,0,1.403,-.108,.358,.348,.303);
  for(const side of [-1,1]){
   box(iron,side*.112,1.322,.31,.042,.076,.042);
   box(hair,side*.272,1.41,.141,.093,.196,.098);
  }
  cyl(hat,0,1.598,0,style===2?.475:.38,.097,12);
  cyl(hat,0,1.736,0,.329,.227,10,.22);
  cyl(scarf,0,1.674,0,.338,.069,10,.322);
  if(style===1)rock(scarf,0,1.884,0,.106);
  if(style===0){
   box(wood,0,.886,-.321,.436,.412,.235);box(beamC,0,.93,-.452,.45,.069,.04);
   box(brass,0,.93,-.48,.09,.09,.03);
  }
 });
}
citizen(-3.51,0,2.83,-1.31,.89,0xac3432,0x253945,0xf1aa33);
citizen(-5.84,0,4.25,2.87,.76,0x387378,0x8a3029,0xf6bc65,1);
citizen(-2.73,0,6.98,3.34,.82,0x244869,0xf3b143,0xab3923);
citizen(3.59,0,2.18,-1.76,.86,0x275586,0x303948,0xef5030);
citizen(4.76,0,1.81,-.67,.73,0xe08534,0xa73735,0x307773,1);
citizen(2.79,-.13,9.66,-1.93,.93,0x326c69,0x87442c,0xffbd49,2);
citizen(-3.51,0,-1.43,.31,.84,0x69497e,0x30364a,0xffb52e,2);
citizen(2.34,0,-.87,2.55,.83,0x893633,0x752a27,0xe6c18c);
// Bake a small colored pool of light into the vertices nearest each lantern.
for(const [name,g] of Object.entries(groups)){
 const geo=new T.BufferGeometry();
 if(!g.bright)for(let i=0;i<g.p.length;i+=3){
  let x=g.p[i],y=g.p[i+1],z=g.p[i+2],red=0,green=0,blue=0;
  for(const [u,v,w,rad,power,cold] of lights){
   const dx=u-x,dy=v-y,dz=w-z,ds=dx*dx+dy*dy+dz*dz;
   if(ds>=rad*rad)continue;
   const angle=Math.max(0,(dx*g.n[i]+dy*g.n[i+1]+dz*g.n[i+2])/Math.max(.01,Math.sqrt(ds)));
   const a=(1-ds/(rad*rad))**3*power*(.23+angle);
   red+=a*(cold?.008:1);green+=a*(cold?.72:.331);blue+=a*(cold?1:.049);
  }
  for(let j=0;j<3;j++)g.c[i+j]=Math.min(1,g.c[i+j]*(1+[red,green,blue][j]*2.65)+[red,green,blue][j]*.092);
 }
 geo.setAttribute('position',new T.Float32BufferAttribute(g.p,3));geo.setAttribute('normal',new T.Float32BufferAttribute(g.n,3));
 geo.setAttribute('color',new T.Uint8BufferAttribute(g.c.map(x=>Math.round(255*x)),3,true));geo.setIndex(g.i);
 const mesh=new T.Mesh(geo,g.bright?lit:mat);mesh.name=name;scene.add(mesh);
}
const water=new T.Mesh(new T.PlaneGeometry(148,148),new T.MeshStandardMaterial({name:'Harbor_water',color:0x115675}));
water.name='Water';water.rotation.x=-pi/2;water.position.y=-1;scene.add(water);
const glb=await new GLTFExporter().parseAsync(scene,{binary:true,onlyVisible:true});
fs.writeFileSync('harbor.glb',Buffer.from(glb));
const stats={id:'env.afterlight.harbor',status:'review',model:'harbor.glb',source:'Original Sculta yard and project-authored scenery',license:'Project-authored',unit:'m',up:'Y',lods:1,collision:false,instances,meshCount:scene.children.length,triangles:scene.children.reduce((a,o)=>a+o.geometry.index.count/3,0)};
fs.writeFileSync('manifest.json',JSON.stringify(stats,null,2));console.log(stats.meshCount,stats.triangles,glb.byteLength);
const js=buildSync({entryPoints:['view.js'],bundle:true,format:'iife',minify:true,write:false}).outputFiles[0].text;
const data={smoke,halos,shadows,lights};
const html=fs.readFileSync('shell.html','utf8').replace('<!--credits-->',()=> '<!--'+fs.readFileSync('../../node_modules/three/LICENSE','utf8')+'-->')
.replace('<!--script-->',()=>'<script>const WATERFRONT='+JSON.stringify(data)+',ASSET="'+Buffer.from(glb).toString('base64')+'";'+js.replaceAll('</script','<\\/script')+'</script>');
fs.writeFileSync('index.html',html);
