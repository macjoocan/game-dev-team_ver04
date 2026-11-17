// Relight the generated sprite atlas in world space without changing alpha.
// Normals are approximated from pixel luminance and silhouette gradients.
const vertex=`attribute vec2 a;varying vec2 uv;void main(){uv=vec2((a.x+1.)*.5,1.-(a.y+1.)*.5);gl_Position=vec4(a,0.,1.);}`;
const fragment=`precision mediump float;varying vec2 uv;uniform sampler2D atlas;uniform vec2 grid;uniform vec2 cell;uniform float actorX;uniform float facing;uniform float ground;uniform vec3 ambient;uniform float normalStrength;uniform float rimStrength;uniform float power;
uniform vec3 lamp0;uniform vec3 lamp1;uniform vec3 lamp2;uniform vec4 color0;uniform vec4 color1;uniform vec4 color2;
float lum(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
vec4 sampleAt(vec2 p){return texture2D(atlas,(cell+clamp(p,vec2(.0035),vec2(.9965)))/grid);}
vec3 lightAt(vec3 lamp,vec4 color,vec2 world,vec3 n,vec2 edgeN,float edge){vec2 d=lamp.xy-world;float dist=length(d);float fall=pow(clamp(1.-dist/lamp.z,0.,1.),1.35);vec3 L=normalize(vec3(d.x,-d.y,125.));float diffuse=.22+.78*max(dot(n,L),0.);float rim=max(dot(edgeN,normalize(d)),0.);return color.rgb*color.a*fall*(diffuse+rim*edge*rimStrength);}
void main(){vec4 p=sampleAt(uv);if(p.a<.5)discard;vec2 step=vec2(1./160.,1./144.);vec4 l=sampleAt(uv-vec2(step.x,0.)),r=sampleAt(uv+vec2(step.x,0.)),t=sampleAt(uv-vec2(0.,step.y)),b=sampleAt(uv+vec2(0.,step.y));
float dx=(lum(r.rgb)-lum(l.rgb))*min(l.a,r.a);float dy=(lum(b.rgb)-lum(t.rgb))*min(t.a,b.a);
vec3 n=normalize(vec3(-dx*normalStrength*facing,dy*normalStrength,1.));vec2 edgeN=vec2((l.a-r.a)*facing,t.a-b.a);float edge=length(edgeN);edgeN=edgeN/max(edge,.001);
vec2 world=vec2(actorX+(uv.x*160.-80.)*facing,ground+uv.y*144.-132.);
vec3 lit=lightAt(lamp0,color0,world,n,edgeN,edge)*(1.+power*.15)+lightAt(lamp1,color1,world,n,edgeN,edge)+lightAt(lamp2,color2,world,n,edgeN,edge);
vec3 c=p.rgb*(ambient+lit);c+=lit*edge*.11;
// Small bright source details retain their emissive read (visor and baton).
float emissive=smoothstep(.6,.9,max(p.r,max(p.g,p.b)));c=mix(c,max(c,p.rgb*.95),emissive*.5);
gl_FragColor=vec4(clamp(c,0.,1.),p.a);
}`;
export class SpriteLighting{
 constructor(images,config,ground){
  this.config=config;this.ground=ground;this.cache=new Map();this.errors=[];
  const canvas=this.canvas=document.createElement('canvas');canvas.width=160;canvas.height=144;
  const g=this.gl=canvas.getContext('webgl',{alpha:true,antialias:false,premultipliedAlpha:false,preserveDrawingBuffer:true});if(!g)throw Error('인물 조명용 WebGL 초기화 실패');
  const shader=(type,code)=>{const s=g.createShader(type);g.shaderSource(s,code);g.compileShader(s);if(!g.getShaderParameter(s,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(s));return s;};
  this.p=g.createProgram();g.attachShader(this.p,shader(g.VERTEX_SHADER,vertex));g.attachShader(this.p,shader(g.FRAGMENT_SHADER,fragment));g.linkProgram(this.p);if(!g.getProgramParameter(this.p,g.LINK_STATUS))throw Error(g.getProgramInfoLog(this.p));g.useProgram(this.p);
  const buffer=g.createBuffer();g.bindBuffer(g.ARRAY_BUFFER,buffer);g.bufferData(g.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),g.STATIC_DRAW);const a=g.getAttribLocation(this.p,'a');g.enableVertexAttribArray(a);g.vertexAttribPointer(a,2,g.FLOAT,false,0,0);
  this.u={};for(const n of ['grid','cell','actorX','facing','ground','ambient','normalStrength','rimStrength','power','lamp0','lamp1','lamp2','color0','color1','color2'])this.u[n]=g.getUniformLocation(this.p,n);
  this.textures={};for(const name of ['hero','enemy']){const t=g.createTexture();g.bindTexture(g.TEXTURE_2D,t);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.NEAREST);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.NEAREST);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE);g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL,false);g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,images[name]);this.textures[name]=t;}
  g.uniform1i(g.getUniformLocation(this.p,'atlas'),0);g.uniform1f(this.u.ground,ground);g.uniform3fv(this.u.ambient,config.ambient);g.uniform1f(this.u.normalStrength,config.normalStrength);g.uniform1f(this.u.rimStrength,config.rimStrength);
  config.lights.forEach((l,i)=>{g.uniform3f(this.u['lamp'+i],l.x,l.y,l.radius);g.uniform4f(this.u['color'+i],...l.color,l.strength);});
 }
 render(name,frame,x,face,powered=false){
  const q=Math.round(x/3)*3,key=[name,frame,q,face,powered].join(':');if(this.cache.has(key))return this.cache.get(key);
  const g=this.gl,cols=name==='hero'?6:4,rows=name==='hero'?4:2;g.useProgram(this.p);g.bindTexture(g.TEXTURE_2D,this.textures[name]);g.viewport(0,0,160,144);g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT);g.uniform2f(this.u.grid,cols,rows);g.uniform2f(this.u.cell,frame%cols,Math.floor(frame/cols));g.uniform1f(this.u.actorX,q);g.uniform1f(this.u.facing,face);g.uniform1f(this.u.power,powered?1:0);g.drawArrays(g.TRIANGLE_STRIP,0,4);const error=g.getError();if(error&&!this.errors.includes(error))this.errors.push(error);
  const copy=document.createElement('canvas');copy.width=160;copy.height=144;copy.getContext('2d').drawImage(this.canvas,0,0);this.cache.set(key,copy);if(this.cache.size>96)this.cache.delete(this.cache.keys().next().value);return copy;
 }
}
