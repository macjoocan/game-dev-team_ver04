// Perspective-projected image planes: original GPT city behind an alpha-cut
// architecture plate. No variable-depth stretching of architectural features.
const VERT=`precision highp float;attribute vec2 a;varying vec2 tex;varying vec2 world;varying float dep;
uniform float camera;uniform float enabled;uniform float layerDepth;uniform vec2 pointer;uniform vec2 size;uniform float depthScale;
void main(){tex=a;dep=layerDepth*enabled;world=a*vec2(1350.,760.);float perspective=1./(1.+dep*depthScale);
vec2 screen=world-vec2(camera*perspective,190.+layerDepth*120.);
float mask=1.-smoothstep(.73,.835,a.y);screen+=pointer*dep*mask*enabled;
gl_Position=vec4(screen.x/size.x*2.-1.,1.-screen.y/size.y*2.,dep*.6,1.);
}`;
const FRAG=`precision highp float;uniform sampler2D colorTex;uniform float enabled;uniform float relief;uniform float lightStrength;uniform float time;uniform float fog;uniform float powered;varying vec2 tex;varying vec2 world;varying float dep;
float lum(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
void main(){vec4 pixel=texture2D(colorTex,tex);if(pixel.a<.5)discard;vec3 base=pixel.rgb;
if(enabled>.5){
 vec2 e=vec2(1./1350.,1./760.);float lx=lum(texture2D(colorTex,tex+vec2(e.x,0.)).rgb)-lum(texture2D(colorTex,tex-vec2(e.x,0.)).rgb);float ly=lum(texture2D(colorTex,tex+vec2(0.,e.y)).rgb)-lum(texture2D(colorTex,tex-vec2(0.,e.y)).rgb);
 vec3 n=normalize(vec3(-lx*relief,ly*relief,1.));
 vec3 light=normalize(vec3(vec2(1185.,95.)-world,250.));float diffuse=max(dot(n,light),0.);
 float atten=exp(-length((world-vec2(1185.,320.))/vec2(800.,620.)));
 vec3 cool=vec3(.86,.96,1.04),warm=vec3(1.0,.59,.24);
 base*=mix(vec3(1.),cool,lightStrength*.45);
 base+=base*warm*diffuse*atten*lightStrength*(1.-dep);
 // A shallow view vector creates grazing highlights on the wet foreground.
 float road=smoothstep(.838,.89,tex.y);vec3 floorN=normalize(vec3(sin(tex.y*640.+time)*.025,.94,.34));vec3 view=normalize(vec3(0.,-.42,1.));vec3 halfV=normalize(light+view);float spec=pow(max(dot(floorN,halfV),0.),28.);
 float streak=pow(max(0.,1.-abs(tex.x-.91)*6.),3.);float ripple=.7+.3*sin(tex.y*520.+time*1.8+sin(tex.x*200.));
 base+=road*warm*(spec*.3+streak*.10*ripple)*(1.+powered*.4);
 // Depth-dependent aerial perspective separates distant silhouettes.
 base=mix(base,vec3(.18,.27,.33),dep*.18*fog);
 float shaft=exp(-pow((world.x-(1230.-world.y*.65))/95.,2.))*smoothstep(70.,160.,world.y)*(1.-smoothstep(600.,680.,world.y));
 base+=warm*shaft*.045*fog*(.92+.08*sin(time*.34));
}
gl_FragColor=vec4(base,1.);}`;
export class DepthBackdrop{
 constructor(image,city,config){
  this.canvas=document.createElement('canvas');this.canvas.width=960;this.canvas.height=540;this.config=config;
  const g=this.gl=this.canvas.getContext('webgl',{alpha:false,antialias:false,preserveDrawingBuffer:true});if(!g)throw Error('입체 배경용 WebGL 초기화 실패');
  const sh=(type,code)=>{const s=g.createShader(type);g.shaderSource(s,code);g.compileShader(s);if(!g.getShaderParameter(s,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(s));return s;};
  this.p=g.createProgram();g.attachShader(this.p,sh(g.VERTEX_SHADER,VERT));g.attachShader(this.p,sh(g.FRAGMENT_SHADER,FRAG));g.linkProgram(this.p);if(!g.getProgramParameter(this.p,g.LINK_STATUS))throw Error(g.getProgramInfoLog(this.p));g.useProgram(this.p);
  const v=[0,0,1,0,0,1,1,0,1,1,0,1];this.count=v.length/2;
  const b=g.createBuffer();g.bindBuffer(g.ARRAY_BUFFER,b);g.bufferData(g.ARRAY_BUFFER,new Float32Array(v),g.STATIC_DRAW);const a=g.getAttribLocation(this.p,'a');g.enableVertexAttribArray(a);g.vertexAttribPointer(a,2,g.FLOAT,false,0,0);
  this.textures=[city,image].map(im=>{const t=g.createTexture();g.bindTexture(g.TEXTURE_2D,t);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.NEAREST);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.NEAREST);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE);g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL,false);g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,im);return t;});
  this.u={};for(const n of ['camera','enabled','layerDepth','pointer','size','depthScale','relief','lightStrength','time','fog','powered'])this.u[n]=g.getUniformLocation(this.p,n);g.uniform1i(g.getUniformLocation(this.p,'colorTex'),0);this.errors=[];
 }
 render(camera,time,options,pointer,powered){const g=this.gl,c=this.config;g.useProgram(this.p);g.viewport(0,0,960,540);g.clearColor(.04,.07,.09,1);g.clearDepth(1);g.enable(g.DEPTH_TEST);g.depthFunc(g.LEQUAL);g.clear(g.COLOR_BUFFER_BIT|g.DEPTH_BUFFER_BIT);g.uniform1f(this.u.camera,camera);g.uniform1f(this.u.enabled,options.effects&&options.depth?1:0);g.uniform2f(this.u.size,960,540);g.uniform2f(this.u.pointer,options.reduced?0:pointer.x,options.reduced?0:pointer.y);g.uniform1f(this.u.depthScale,c.depthScale);g.uniform1f(this.u.relief,c.reliefStrength);g.uniform1f(this.u.lightStrength,c.lightStrength);g.uniform1f(this.u.time,options.reduced?0:time);g.uniform1f(this.u.fog,options.fog?1:0);g.uniform1f(this.u.powered,powered?1:0);for(let i=0;i<2;i++){g.bindTexture(g.TEXTURE_2D,this.textures[i]);g.uniform1f(this.u.layerDepth,i===0?.9:0);g.drawArrays(g.TRIANGLES,0,this.count);}const error=g.getError();if(error&&!this.errors.includes(error))this.errors.push(error);return this.canvas;}
}
