import * as T from 'three';
import palette from './palette.json';
// All styles and camera distances share one fixed sRGB palette.
function colorCube(){
 const size=40, cube=new Uint8Array(size**3*4);
 const paletteRGB=Object.values(palette.harbor).map(c=>c.slice(1).match(/../g).map(b=>parseInt(b,16)));
 for(let i=0;i<size**3;i++){
  const R=i%size*255/(size-1),G=Math.floor(i/size)%size*255/(size-1),B=Math.floor(i/(size*size))*255/(size-1);
  let cost=Infinity,match;
  for(const c of paletteRGB){
   let u=R-c[0],v=G-c[1],w=B-c[2];
   const d=u*u*.85+v*v*1.25+w*w*.87+(u*.22+v*.61+w*.17)**2*.7;
   if(d<cost){cost=d;match=c}
  }
  cube.set(match,4*i);cube[4*i+3]=255;
 }
 const lut=new T.Data3DTexture(cube,size,size,size);lut.needsUpdate=true;
 return lut;
}
export function ink(renderer){
 const target=new T.WebGLRenderTarget(4,4,{depthTexture:new T.DepthTexture(4,4),type:renderer.extensions.has('EXT_color_buffer_float')?T.HalfFloatType:T.UnsignedByteType});
 target.depthTexture.minFilter=target.depthTexture.magFilter=T.NearestFilter;
 const uni={tex:{value:target.texture},zbuf:{value:target.depthTexture},lut:{value:colorCube()},size:{value:new T.Vector2()},pitch:{value:4},gap:{value:0}};
 const pass=new T.ShaderMaterial({depthTest:false,depthWrite:false,uniforms:uni,vertexShader:`void main(){gl_Position=vec4(position.xy,0.,1.);}`,
 fragmentShader:`
 uniform sampler2D tex,zbuf;
 uniform highp sampler3D lut;
 uniform vec2 size;
 uniform float pitch,gap;
 float depthAt(vec2 p){return texture2D(zbuf,p).r*159.9;}
 float lum(vec3 c){return dot(c,vec3(.24,.64,.12));}
 void main(){
    vec2 cell=floor(gl_FragCoord.xy/pitch);
    vec2 uv=(cell+.5)/size;
    vec2 dx=vec2(1./size.x,0.),dy=vec2(0.,1./size.y);
    vec3 c=texture2D(tex,uv).rgb;
    vec3 l=texture2D(tex,uv-dx).rgb,r=texture2D(tex,uv+dx).rgb;
    vec3 t=texture2D(tex,uv+dy).rgb,b=texture2D(tex,uv-dy).rgb;
    float z=depthAt(uv),zt=depthAt(uv+dy),zb=depthAt(uv-dy),zl=depthAt(uv-dx),zr=depthAt(uv+dx);
    float edge=max(z-min(min(zt,zb),min(zl,zr)),0.);
    float outline=smoothstep(gap,gap*1.9,edge);
    float contrast=clamp(lum(c)-lum((t+b+l+r)*.25),-.16,.28);
    vec3 srgb=sRGBTransferOETF(vec4(max(c,vec3(0.)),1.)).rgb;
    srgb=mix(vec3(lum(srgb)),srgb,1.18);
    srgb=(srgb-.35)*1.08+.35+contrast*.23;
    srgb*=vec3(.94,.97,1.02);
    float ramp=smoothstep(.19,.9,lum(srgb));
    srgb+=mix(vec3(-.009,.002,.038),vec3(.06,.016,-.026),ramp);
    float shade=outline*(1.-smoothstep(.41,.88,lum(srgb))*.63);
    srgb=mix(srgb,vec3(.056,.042,.15),shade*.73);
    srgb*=1.-smoothstep(.37,.72,length(uv-.5))*.31;
    gl_FragColor=vec4(texture(lut,clamp(srgb,0.,1.)*.975+.0125).rgb,1.);
 }`});
 const screen=new T.Scene(),ortho=new T.OrthographicCamera(-1,1,1,-1,0,1);
 const mesh=new T.Mesh(new T.PlaneGeometry(2,2),pass);mesh.frustumCulled=false;screen.add(mesh);
 const dims=new T.Vector2();
 return function draw(scene,camera,water,style){
  renderer.getDrawingBufferSize(dims);
  if(style==='3d'){
    water.size.value.copy(dims);
    renderer.render(scene,camera);return
  }
  const ideal=Math.min(dims.x/384,dims.y/240);
  const base=Math.max(2,Math.round(ideal));
  const scale=style==='fine'?Math.min(base-1,Math.max(1,Math.round(ideal*.72))):style==='chunky'?Math.max(base+1,Math.round(ideal*1.52)):base;
  const w=Math.ceil(dims.x/scale),h=Math.ceil(dims.y/scale);
  target.setSize(w*2,h*2);
  uni.size.value.set(w,h);uni.pitch.value=scale;
  uni.gap.value=Math.max(.16,1.36*(camera.top-camera.bottom)/camera.zoom/h/Math.max(.16,Math.abs(camera.matrixWorld.elements[9])));
  water.size.value.set(2*w,2*h);
  renderer.setRenderTarget(target);renderer.render(scene,camera);renderer.setRenderTarget(null);
  renderer.render(screen,ortho)
 }
}
