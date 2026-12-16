import bpy, math, sys, json, struct, time
import numpy as np
from pathlib import Path
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
from math import sin,cos,pi,exp
root=Path(__file__).resolve().parent
dst=root/'final'
maps=root/'maps'
sc=bpy.context.scene
rig=next(o for o in sc.objects if o.type=='ARMATURE')
obs=[o for o in sc.objects if o.type=='MESH']
assert len(obs)==9 and len(rig.data.bones)==70
mats={m.name.removeprefix("Nova_"):m for o in obs for m in o.data.materials}
def lin(c):
 a=np.array([int(c[i:i+2],16)/255 for i in [0,2,4]])
 return np.where(a<.04045,a/12.92,((a+.055)/1.055)**2.4)
def unit(q):return q/max(np.linalg.norm(q),1e-7)
def sat(a):return np.clip(a,0,1)
# Periodic procedural surfaces. The normal Y axis points up in texture space.
N=512
v,u=(np.mgrid[:N,:N]+.5)/N
rng=np.random.default_rng(516)
def noise(nx,ny=None):
 ny=ny or nx
 tab=rng.standard_normal((ny,nx))
 i,j=np.floor(u*nx).astype(int),np.floor(v*ny).astype(int)
 x,y=u*nx-i,v*ny-j
 x=x*x*(3-2*x);y=y*y*(3-2*y)
 def r(dx,dy):return tab[(j+dy)%ny,(i+dx)%nx]
 return (1-y)*((1-x)*r(0,0)+x*r(1,0))+y*((1-x)*r(0,1)+x*r(1,1))
def w(t):return np.cos(t*2*pi)
def output(f,data,linear=True):
 data=np.broadcast_to(data,(N,N,3)).copy()
 im=bpy.data.images.new(f,width=N,height=N,alpha=False,float_buffer=False)
 im.colorspace_settings.name='Non-Color' if linear else 'sRGB'
 px=np.concatenate((sat(data),np.ones((N,N,1))),axis=-1)
 im.pixels.foreach_set(px.astype(np.float32).ravel())
 im.update();im.file_format='PNG';im.filepath_raw=str(maps/(f+'.png'))
 im.save();im.pack()
 return im
def family(k):
 if k in ('ginger','hair','shade','copper','shine'):return 'hair'
 if k in ('cap','teal','mint','navy','red','orange','ivory'):return 'twill'
 if k in ('belt','sole','leather','glove'):return 'leather'
 if k in ('brass','gold'):return 'metal'
 return 'plain'
def texture(k):
 grain=noise(210)
 mottling=.5*noise(7)+.26*noise(24)+.15*noise(63)
 if k=='hair':
  q=u+.004*w(2*v+2*u)+.0019*w(3*v-u)+.0014*noise(8,3)
  lock=.40*w(11*q+v)+.27*w(23*q-v)+.20*w(39*q+v)+.14*w(64*q-v)
  line=.55*noise(132,6)+.32*noise(220,12)
  ht=lock+.12*line
  val=.86+.20*lock+.07*line+.028*mottling
  rough=.46-.15*lock+.039*line
  metal=0;power=1.12
 elif k=='twill':
  x,y=u*56+.035*noise(12),v*56+.035*noise(12)
  pattern=.5+.5*w((x+y)*.25)
  thread=pattern*w(x)+(1-pattern)*w(y)
  rib=w((x+y)*.25)
  ht=.42*thread+.24*rib+.09*grain+.12*mottling
  val=.89+.075*thread+.04*rib+.046*mottling+.025*grain
  rough=.73+.057*grain-.055*rib
  metal=0;power=.89
 elif k=='leather':
  # Pebbled leather with a low-frequency dye variation.
  pores=np.abs(noise(26)+.3*noise(63)+.12*grain)
  seam=np.exp(-pores*4)
  ht=-.45*seam+.18*noise(60)+.12*noise(128)+.05*grain+.45*mottling
  val=.86+.068*mottling-.087*seam+.024*grain
  rough=.54+.084*seam-.09*mottling+.052*grain
  metal=0;power=.95
 elif k=='metal':
  scratches=.7*noise(5,208)+.3*noise(34,156)
  ht=.082*scratches+.055*grain
  val=.937+.04*scratches+.034*mottling
  rough=.312+.07*scratches+.03*mottling
  metal=.44;power=.72
 dx=(np.roll(ht,1,1)-np.roll(ht,-1,1))*power
 dy=(np.roll(ht,1,0)-np.roll(ht,-1,0))*power
 vec=np.stack([dx,dy,np.ones_like(dx)],axis=-1);vec/=np.linalg.norm(vec,axis=-1,keepdims=True)
 mr=np.stack([np.ones_like(rough),rough,np.full_like(rough,metal)],axis=-1)
 return (output(k+'-normal',.5+.5*vec),output(k+'-rough-metal',mr),val)
fields={k:texture(k) for k in ['hair','twill','leather','metal']}
print('FIELDS',flush=True)
# UV charts follow each strand or garment ring so fibres run along the surface.
def create_uv(ob,points):
 me=ob.data
 uv=me.uv_layers.new(name='NovaUV')
 rings={}
 caps=[p for p in me.polygons if len(p.vertices)>=8]
 for f,g in zip(caps[::2],caps[1::2]):
  base=min(f.vertices);limit=max(g.vertices)+1;n=len(f.vertices)
  if len(g.vertices)!=n or (limit-base)%n:continue
  count=(limit-base)//n
  block=points[base:limit].reshape(count,n,3)
  widths=np.linalg.norm(block-np.roll(block,1,axis=1),axis=-1).sum(1)
  along=np.r_[0,np.cumsum(np.linalg.norm(np.diff(block,axis=0),axis=-1).mean(1))]
  for i in range(base,limit):rings[i]=(base,n,widths,along)
 arr=np.zeros((len(me.loops),2),np.float32)
 for p in me.polygons:
  idx=p.vertices[:]
  name=me.materials[p.material_index].name[5:];fam=family(name)
  size={'twill':.22,'metal':.13,'leather':.18,'hair':.26,'plain':.25}[fam]
  if name=='glove':size=.115
  if fam=='twill':size=.18
  if len(idx)==4 and idx[0] in rings:
   base,n,widths,along=rings[idx[0]]
   strand=fam=='hair' and ob.name=='Nova_Hair'
   # Constant circumference per island avoids shear across a seam.
   repeat=max(1,round(np.quantile(widths,.75)/size))
   j=(idx[0]-base)%n
   for k,li in enumerate(p.loop_indices):
    r=(idx[k]-base)//n
    px=(j+int(k in (1,2)))/n
    arr[li]=[px*(1 if strand else repeat),along[r]/(max(.005,along[-1]) if strand else size)]
  else:
   axis=int(np.argmax(np.abs(p.normal)))
   for li,i in zip(p.loop_indices,idx):
    arr[li]=points[i,[(axis+1)%3,(axis+2)%3]]/size
 uv.data.foreach_set('uv',arr.ravel())
 if ob.name=='Nova_Face':
  for loop in me.loops:
   if loop.vertex_index<skull_count:uv.data[loop.index].uv=face_uv[loop.vertex_index]
 me.update()
points={ob:np.array([tuple(ob.matrix_world@p.co) for p in ob.data.vertices]) for ob in obs}
pool=[];ff=[]
for ob in obs:
 for p in ob.data.polygons:ff.append(tuple(i+len(pool) for i in p.vertices))
 pool.extend([tuple(v) for v in points[ob]])
tree=BVHTree.FromPolygons(pool,ff)
# Short rays preserve contact shading without baking a permanent key light.
def shade(ob):
 me=ob.data
 attr=me.color_attributes.new(name='Surface',type='FLOAT_COLOR',domain='POINT')
 me.color_attributes.active_color=attr
 labels=['']*len(me.vertices)
 for p in me.polygons:
  for i in p.vertices:labels[i]=me.materials[p.material_index].name[5:]
 data=np.ones((len(labels),4),np.float32)
 for i,co in enumerate(points[ob]):
  x,y,z=co;mat=labels[i];fam=family(mat)
  if mat in ('portrait','ink','mouth','white','rose') or (ob.name=='Nova_Face' and mat=='ivory'):continue
  n=me.vertices[i].normal.normalized()
  t=n.orthogonal().normalized();b=n.cross(t)
  pos=Vector(co)+n*.002
  reach=.075 if ob.name not in ('Nova_Glove_L','Nova_Glove_R') else .014
  ao=0
  for d in rays:
   direction=t*d.x+b*d.y+n*d.z
   dist=tree.ray_cast(pos,direction,reach)[3]
   if dist is not None:ao+=1-dist/reach
  ao/=len(rays)
  cm=np.array([1.,1.,1.])
  if fam=='hair':
   cm*=np.array([.74,.49,.53])+sat((z-1.08)/.45)*np.array([.47,.71,.45])
   band=exp(-((z-1.355+.034*sin(x*19))/.045)**2)
   cm+=band*np.array([.27,.35,.21])
  elif mat=='skin':
   cheek=exp(-((abs(x)-.145)/.076)**2-((z-1.255)/.048)**2) if y<-.11 else 0.
   cm*=np.array([1,.99-.32*cheek,.95-.16*cheek])
  elif mat=='iris':
   cm*=.45+1.05*sat((1.392-z)/.079)
  elif fam=='twill':
   lift=.74+.31*sat((z-.55)/.51)
   if ob.name=='Nova_FlightCap':lift=.65+.43*sat((z-1.47)/.19)
   cm*=np.array([lift*.93,lift,lift*1.05])
  elif fam=='leather':cm*=.81+.19*sat(z/.235)
  if ob.name=='Nova_Face' and mat=='skin':
   # Eye, lash and mouth islands are graphic overlays. They cast no occlusion into skin.
   ao=.09*sat((z-1.38)/.10)+.09*sat((abs(x)-.14)/.09)+.09*sat((1.21-z)/.10)
   cm*=np.array([1,.98,.96])
  if ob.name=='Nova_Face' and mat in ('iris','aqua'):
   ao=0
   cm*=np.array([.82,.99,1.0])*(.48+.52*sat((1.365-z)/.059))
  if mat=='teal':
   cm*=np.array([1.,1.,.99])
  if ob.name=='Nova_Hair' and fam=='hair':
   cm*=np.array([1.19,1.09,1.0])
  cm*=np.exp(-ao*np.array([1.25,1.51,1.39]))
  data[i,:3]=np.clip(cm,.15,1.0)
 attr.data.foreach_set('color',data.ravel())
 me.update()
rays=[]
for i in range(24):
 z=math.sqrt((i+.5)/24);a=i*2.399963
 rays.append(Vector((math.sqrt(1-z*z)*cos(a),math.sqrt(1-z*z)*sin(a),z)))
for ob in obs:
 create_uv(ob,points[ob]);shade(ob)
 print('UV + AO',ob.name,flush=True)
def nodes(mat):
 bs=next(n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
 return mat.node_tree.nodes,mat.node_tree.links,bs
for k,mat in mats.items():
 ns,ls,bs=nodes(mat)
 fam=family(k)
 bs.inputs['Roughness'].default_value=.33 if k in ('iris','aqua','ink') else .66
 if k=='portrait':
  im=bpy.data.images.load(str(root/'reference.png'));im.pack()
  node=ns.new('ShaderNodeTexImage');node.image=im;node.location=(-740,280)
  ls.new(node.outputs['Color'],bs.inputs['Base Color'])
  bs.inputs['Roughness'].default_value=.82
  bs.inputs['Specular IOR Level'].default_value=.12
  continue
 if fam=='plain':continue
 normal,mr,val=fields[fam]
 base=np.asarray(bs.inputs['Base Color'].default_value[:3])
 color=output(k+'-color',(sat(val[...,None])*base)**(1/2.2),False)
 def tex(image,x,y):
  t=ns.new('ShaderNodeTexImage');t.image=image;t.location=(x,y)
  return t.outputs['Color']
 n=ns.new('ShaderNodeNormalMap');n.location=(-340,-420)
 n.inputs['Strength'].default_value={'hair':.95,'metal':.70,'twill':.75,'leather':.8}[fam]
 ls.new(tex(normal,-720,-460),n.inputs['Color'])
 ls.new(n.outputs['Normal'],bs.inputs['Normal'])
 separate=ns.new('ShaderNodeSeparateColor');separate.location=(-340,-130)
 ls.new(tex(mr,-720,-120),separate.inputs[0])
 ls.new(separate.outputs[1],bs.inputs['Roughness'])
 ls.new(separate.outputs[2],bs.inputs['Metallic'])
 ls.new(tex(color,-720,250),bs.inputs['Base Color'])
bpy.context.view_layer.update()
opts={'export_format':'GLB','export_animation_mode':'ACTIONS','export_animations':True,'export_force_sampling':True,'export_all_influences':True,'export_rest_position_armature':True,'export_def_bones':False,'export_apply':False,'export_yup':True,'export_tangents':True,'export_texcoords':True,'export_normals':True}
keys=bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
if 'export_vertex_color' in keys:opts['export_vertex_color']='ACTIVE'
# Only triangulate the flat end caps of the source lathe surfaces on export.
import bmesh
original=[]
for ob in obs:
 if all(len(p.vertices)<=4 for p in ob.data.polygons):continue
 original.append((ob,ob.data))
 ob.data=ob.data.copy()
 bm=bmesh.new();bm.from_mesh(ob.data)
 bmesh.ops.triangulate(bm,faces=[f for f in bm.faces if len(f.verts)>4],ngon_method='EAR_CLIP')
 bm.to_mesh(ob.data);bm.free();ob.data.update()
bpy.context.view_layer.update()
bpy.ops.export_scene.gltf(filepath=str(dst/'character.glb'),**opts)
for ob,source in original:
 tmp=ob.data;ob.data=source;bpy.data.meshes.remove(tmp)
# Use the identical colour attribute for Blender's material preview.
for k,mat in mats.items():
 ns,ls,bs=nodes(mat)
 attr=ns.new('ShaderNodeVertexColor');attr.layer_name='Surface';attr.location=(-680,530)
 mul=ns.new('ShaderNodeMixRGB');mul.blend_type='MULTIPLY';mul.inputs[0].default_value=1.;mul.location=(-300,300)
 port=bs.inputs['Base Color']
 if port.links:ls.new(port.links[0].from_socket,mul.inputs[1])
 else:mul.inputs[1].default_value=port.default_value
 ls.new(attr.outputs['Color'],mul.inputs[2]);ls.new(mul.outputs[0],port)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(dst/'character.blend'),compress=True)
raw=(dst/'character.glb').read_bytes()
j=json.loads(raw[20:20+struct.unpack_from('<I',raw,12)[0]])
print('MATERIALS',len(j['materials']),'IMAGES',len(j.get('images',[])),'NORMAL',sum('normalTexture' in m for m in j['materials']),'MR',sum('metallicRoughnessTexture' in m.get('pbrMetallicRoughness',{}) for m in j['materials']))
import collections
print('ATTRIBUTES',collections.Counter(tuple(p['attributes']) for m in j['meshes'] for p in m['primitives']))

exec((root/'names.py').read_text('utf-8-sig'))
