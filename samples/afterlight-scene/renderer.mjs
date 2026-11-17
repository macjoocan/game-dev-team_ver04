// Scene layers are composited to a low-resolution texture. All postprocessing
// below runs on WebGL: bloom extraction, separable blur, grading and fog.
const VERT=`attribute vec2 a;varying vec2 uv;void main(){uv=(a+1.)*.5;gl_Position=vec4(a,0.,1.);}`;
const FRAG=`precision mediump float;
varying vec2 uv;uniform sampler2D scene;uniform sampler2D bloom;uniform vec2 resolution;uniform vec2 direction;
uniform float pass;uniform float time;uniform float enabled;uniform float wet;uniform float fog;uniform float strength;uniform float threshold;uniform float vignette;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
void main(){
 vec2 p=uv;
 if(pass<.5){vec3 c=texture2D(scene,p).rgb;float l=max(c.r,max(c.g,c.b));gl_FragColor=vec4(c*smoothstep(threshold,1.,l),1.);return;}
 if(pass<1.5){vec2 d=direction/resolution;vec3 c=texture2D(scene,p).rgb*.227027;c+=(texture2D(scene,p+d*1.384615).rgb+texture2D(scene,p-d*1.384615).rgb)*.316216;c+=(texture2D(scene,p+d*3.230769).rgb+texture2D(scene,p-d*3.230769).rgb)*.070270;gl_FragColor=vec4(c,1.);return;}
 // FBO coordinates have y=0 at the floor. Distort only wet road below the feet.
 float floorMask=1.-smoothstep(.13,.18,p.y);
 p.x+=sin(p.y*310.+time*2.5)*.0012*floorMask*wet*enabled;
 vec3 c=texture2D(scene,p).rgb;
 if(enabled>.5){
  c+=texture2D(bloom,uv).rgb*strength;
  float l=dot(c,vec3(.2126,.7152,.0722));
  c=mix(c,vec3(l),.07);c*=vec3(.94,1.015,1.04);c+=vec3(.016,.027,.035)*(1.-smoothstep(.1,.55,l));
  c+=vec3(.025,.012,-.008)*smoothstep(.36,.9,l);
  float n=noise(vec2(uv.x*5.+time*.035,uv.y*8.-time*.013));
  float bank=exp(-pow((uv.y-.24)*7.,2.));
  c=mix(c,vec3(.29,.37,.39),n*bank*fog);
  float edge=pow(length((uv-.5)*vec2(1.05,.8)),1.5);
  c*=1.-edge*vignette;c+=vec3((hash(uv*resolution)-.5)*.007);
 }
 gl_FragColor=vec4(c,1.);
}`;
export class PostRenderer{
 constructor(canvas,config){
  this.c=config;this.gl=canvas.getContext('webgl',{alpha:false,antialias:false,preserveDrawingBuffer:true});
  if(!this.gl)throw Error('WebGL을 사용할 수 없습니다. 브라우저 하드웨어 가속 설정을 확인해 주세요.');
  const g=this.gl;
  const shader=(type,source)=>{const s=g.createShader(type);g.shaderSource(s,source);g.compileShader(s);if(!g.getShaderParameter(s,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(s));return s;};
  this.p=g.createProgram();g.attachShader(this.p,shader(g.VERTEX_SHADER,VERT));g.attachShader(this.p,shader(g.FRAGMENT_SHADER,FRAG));g.linkProgram(this.p);if(!g.getProgramParameter(this.p,g.LINK_STATUS))throw Error(g.getProgramInfoLog(this.p));g.useProgram(this.p);
  const buf=g.createBuffer();g.bindBuffer(g.ARRAY_BUFFER,buf);g.bufferData(g.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),g.STATIC_DRAW);const a=g.getAttribLocation(this.p,'a');g.enableVertexAttribArray(a);g.vertexAttribPointer(a,2,g.FLOAT,false,0,0);
  this.u={};for(const n of ['scene','bloom','resolution','direction','pass','time','enabled','wet','fog','strength','threshold','vignette'])this.u[n]=g.getUniformLocation(this.p,n);
  this.source=this.texture(canvas.width,canvas.height,false);
  this.targets=[0,1].map(()=>{const t=this.texture(canvas.width/2,canvas.height/2,true),f=g.createFramebuffer();g.bindFramebuffer(g.FRAMEBUFFER,f);g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,t,0);if(g.checkFramebufferStatus(g.FRAMEBUFFER)!==g.FRAMEBUFFER_COMPLETE)throw Error('WebGL framebuffer incomplete');return{t,f};});
  g.uniform1i(this.u.scene,0);g.uniform1i(this.u.bloom,1);this.errors=[];
 }
 texture(w,h,linear){const g=this.gl,t=g.createTexture();g.bindTexture(g.TEXTURE_2D,t);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,linear?g.LINEAR:g.NEAREST);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,linear?g.LINEAR:g.NEAREST);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE);g.texImage2D(g.TEXTURE_2D,0,g.RGBA,w,h,0,g.RGBA,g.UNSIGNED_BYTE,null);return t;}
 render(source,time,options){const g=this.gl,w=g.canvas.width,h=g.canvas.height;g.useProgram(this.p);g.activeTexture(g.TEXTURE1);g.bindTexture(g.TEXTURE_2D,this.source);g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D,this.source);g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL,true);g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,source);
  g.uniform1f(this.u.threshold,this.c.bloomThreshold);g.uniform1f(this.u.time,options.reduced?0:time);g.uniform1f(this.u.enabled,options.effects?1:0);g.uniform1f(this.u.wet,options.reduced?0:1);g.uniform1f(this.u.fog,options.fog?this.c.fogStrength:0);g.uniform1f(this.u.strength,options.bloom?this.c.bloomStrength:0);g.uniform1f(this.u.vignette,this.c.vignette);
  const draw=(target,input,pass,dx=0,dy=0)=>{g.bindFramebuffer(g.FRAMEBUFFER,target?.f||null);g.viewport(0,0,target?w/2:w,target?h/2:h);g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D,input);g.uniform1f(this.u.pass,pass);g.uniform2f(this.u.resolution,w/2,h/2);g.uniform2f(this.u.direction,dx,dy);g.drawArrays(g.TRIANGLE_STRIP,0,4);};
  draw(this.targets[0],this.source,0);draw(this.targets[1],this.targets[0].t,1,2,0);draw(this.targets[0],this.targets[1].t,1,0,2);
  g.activeTexture(g.TEXTURE1);g.bindTexture(g.TEXTURE_2D,this.targets[0].t);draw(null,this.source,2);
  const err=g.getError();if(err&&!this.errors.includes(err))this.errors.push(err);
 }
}
