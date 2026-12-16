import bpy,math,json,sys,collections
import numpy as np
from pathlib import Path
from mathutils import Vector as V, Euler, Matrix
from math import sin,cos,pi,sqrt
folder=Path(__file__).resolve().parent
if not bpy.app.background:
 raise RuntimeError("Use an isolated Blender background process")
if any((folder/'final'/name).exists() for name in ('character.glb','character.blend')):
 raise FileExistsError("Choose a fresh output directory")
sc=bpy.context.scene
if len([o for o in sc.objects if o.type=='ARMATURE'])!=1 or not (folder/'reference.png').is_file():
 raise RuntimeError("Expected the Nova input scene and portrait")
rig=next(o for o in sc.objects if o.type=='ARMATURE')
for ob in list(bpy.data.objects):
 if ob!=rig:bpy.data.objects.remove(ob,do_unlink=True)
for b in rig.pose.bones:b.custom_shape=None
rig.name='Nova_70'
rig.data.name='CrewBody70'
rig.animation_data.action=bpy.data.actions['Idle__Idle']
sc.frame_set(1)
rig.show_in_front=False
H='bip_neck'; T='bip_spine02'; B='bip_spine01'; R='Root'
pal={'portrait':'ffffff','ink':'17182b','hair':'9e3821','shade':'63202b','ginger':'c74a22','copper':'e7804b','shine':'ffb467','rose':'f79473','skin':'f3ad88','mouth':'862e36','blush':'ff875e','ivory':'fff3cf','white':'fffefd','iris':'158991','aqua':'64e7d6','teal':'0e5970','cap':'123949','mint':'1d8586','navy':'342942','belt':'392937','leather':'813f28','gold':'ffbe55','brass':'bf6a23','red':'cd3025','orange':'ff6d28','glove':'ffebd4','sole':'292233'}
def linear(c):
 v=int(c,16)/255
 return v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4
mats={}
for name,color in pal.items():
 mat=bpy.data.materials.new('Nova_'+name)
 if not mat.node_tree:
  import warnings
  with warnings.catch_warnings():
   warnings.simplefilter('ignore');mat.use_nodes=True
 bs=next(n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
 mat.diffuse_color=tuple(linear(color[i:i+2]) for i in (0,2,4))+(1,)
 bs.inputs['Base Color'].default_value=mat.diffuse_color
 bs.inputs['Metallic'].default_value=.42 if name in ['gold','brass'] else 0
 bs.inputs['Roughness'].default_value=.31 if name in ['gold','brass','iris'] else .68
 bs.inputs['Specular IOR Level'].default_value=.19
 mats[name]=mat
def mix(a,b,t):
 t=max(0,min(1,t));t=t*t*(3-2*t)
 return {a:1-t,b:t}
class Part:
 def __init__(self,name):
  self.name=name;self.v=[];self.w=[];self.f=[];self.m=[]
 def add(self,p,w):
  i=len(self.v);self.v.append(tuple(p));self.w.append({w:1} if isinstance(w,str) else w);return i
 def face(self,idx,m):
  self.f.append(tuple(idx));self.m.append(m)
 def finish(self):
  me=bpy.data.meshes.new(self.name)
  inv=rig.matrix_world.inverted()
  me.from_pydata([inv@(V(p)*.001) for p in self.v],[],self.f)
  assert not me.validate(verbose=False),self.name
  ob=bpy.data.objects.new(self.name,me);sc.collection.objects.link(ob)
  ob.parent=rig;ob.matrix_parent_inverse=Matrix.Identity(4)
  slots=list(dict.fromkeys(self.m))
  for m in slots:me.materials.append(mats[m])
  for f,m in zip(me.polygons,self.m):f.material_index=slots.index(m);f.use_smooth=True
  groups={}
  for i,row in enumerate(self.w):
   for k,w in row.items():
    if w<1e-6:continue
    assert k in rig.data.bones,k
    if k not in groups:groups[k]=ob.vertex_groups.new(name=k)
    groups[k].add([i],w,'REPLACE')
  ob.modifiers.new('Body70','ARMATURE').object=rig
  me.update()
  return ob
parts=[]
def part(name):
 global mesh
 mesh=Part(name);parts.append(mesh)
def surface(rows,material,close=True):
 for j,(a,b) in enumerate(zip(rows,rows[1:])):
  for i in range(len(a)):
   k=(i+1)%len(a)
   mesh.face([a[i],a[k],b[k],b[i]],material)
 if close:
  mesh.face(rows[0][::-1],material);mesh.face(rows[-1],material)
def lathe(profile,m,w,n=28,center=(0,0,0),rot=(0,0,0)):
 r=Euler(rot).to_matrix();c=V(center);rows=[]
 for z,xr,yr,*rest in profile:
  x,y=rest or [0,0]
  rows.append([mesh.add(c+r@V((x+xr*cos(i*2*pi/n),y+yr*sin(i*2*pi/n),z)),w(z) if callable(w) else w) for i in range(n)])
 surface(rows,m)
def ball(c,scale,m,w,rot=(0,0,0),n=24):
 x,y,z=scale;N=max(8,n//2)
 lathe([(z*sin(t),x*cos(t),y*cos(t)) for t in np.linspace(-1.542,1.542,N+1)],m,w,n,c,rot)
def strand(path,m,w,depth=1,n=12,samples=4,axis=(0,1,0)):
 pts=[np.array(v,dtype=float) for v in path];knots=[pts[0]]+pts+[pts[-1]]
 s=[]
 for j in range(len(pts)-1):
  a,b,c,d=knots[j:j+4]
  for t in np.arange(samples)/samples:s.append(b+.5*t*((c-a)+t*((2*a-5*b+4*c-d)+t*(-a+3*b-3*c+d))))
 s.append(pts[-1]);rows=[];u=None
 for j,p in enumerate(s):
  tangent=V((s[min(j+1,len(s)-1)]-s[max(0,j-1)])[:3]).normalized()
  if u is None:u=V(axis).cross(tangent).normalized()
  else:u=(u-tangent*u.dot(tangent)).normalized()
  if u.length<.1:u=tangent.orthogonal().normalized()
  v=tangent.cross(u)
  rows.append([mesh.add(V(p[:3])+max(.45,float(p[3]))*(u*cos(t)+v*depth*sin(t)),w) for t in np.arange(n)*(2*pi/n)])
 surface(rows,m)
def band(z,rx,ry,h,m,w,cx=0,cy=-29):
 lathe([(z-h*.5,rx-3,ry-3),(z-h*.37,rx,ry),(z+h*.37,rx,ry),(z+h*.5,rx-3,ry-3)],m,w,32,(cx,cy,0))

part('Nova_Face')
# Each contour is described in source-image Y, silhouette radius, depth radius and sagittal center (mm).
profile=np.array([(85,22,30,2),(110,110,127,1),(150,173,169,0),(212,218,198,-8),(265,238,211,-15),(310,246,216,-21),(360,248,215,-24),(399,245,207,-30),(429,239,203,-34),(457,226,193,-41),(480,207,181,-49),(505,173,157,-64),(525,130,132,-80),(542,84,97,-99),(552,48,63,-116),(556,20,30,-130),(557,5,9,-138)],float)
def section(y):
 j=max(0,min(len(profile)-2,np.searchsorted(profile[:,0],y)-1))
 a,b,c,d=profile[max(0,j-1)],profile[j],profile[j+1],profile[min(j+2,len(profile)-1)]
 t=(y-b[0])/(c[0]-b[0])
 return ((1-t)**2*(1+2*t)*b+t*t*(3-2*t)*c+(c[0]-b[0])*t*(1-t)*((1-t)*(c-a)/(c[0]-a[0])-t*(d-b)/(d[0]-b[0])))[1:]
def curve(x):return min(1,max(0,x))**2*(3-2*min(1,max(0,x)))
face_uv=[];rows=[]
for yp in np.linspace(557,85,101):
 row=[]
 rx,ry,cy=section(yp)
 for t in np.arange(128)*2*pi/128:
  x=rx*sin(t)
  q=cos(t)
  px=622+x/1.324
  def G(x0,y0,sx,sy):return math.exp(-((px-x0)/sx)**2-((yp-y0)/sy)**2)
  nose=13*G(624,433,23,19)+6*G(622,403,16,42)+6*(G(606,441,10,9)+G(642,441,10,9))
  mouth=4*G(623,470,51,20)+3*G(622,492,36,12)-1*G(623,479,50,4)
  orbital=sum(4*G(i,346,59,46)-6*G(i,369,40,29)-6*G(i,295,62,22) for i in (531,712))
  cheeks=9*(G(519,425,50,37)+G(729,425,50,37))
  y=cy-ry*math.copysign(abs(q)**.83,q)-curve(q*2)*(nose+mouth+cheeks-orbital)
  z=1103+(557-yp)*1.19
  row.append(mesh.add((x,y,z),'bip_neck'))
  # Keep the source portrait inside its hairline and under the sculpted fringe.
  # Align pupils, nose and lips to the new portrait; pull the lateral UVs away from the hair.
  imgy=float(np.interp(yp,[85,225,270,312,369,425,436,478,511,535,557],[256,301,320,367,433,469,478,515,544,557,566]))
  spread=np.interp(imgy,[250,317,360,386,412,448,476,494,520,544,558,566],[135,141,161,176,182,179,163,141,127,98,69,28])
  dx=(px-622)*1.075
  imgx=627+np.clip(dx,-spread,spread)
  if imgy>=474:
   rim=np.interp(imgy,[474,484,492,510,523,543,562,566],[159,145,128,125,118,92,48,24])
   excess=max(0,abs(dx)-rim)
   imgx=627+np.clip(dx,-rim,rim)*(1-.32*curve(excess/36))
  face_uv.append((imgx/1254,1-imgy/1254))
 rows.append(row)
surface(rows,'portrait')
skull_count=len(face_uv)
for side in [-1,1]:
 ball((side*236,-41,1291),(44,29,60),'skin',H,(0,side*.25,0))
 ball((side*252,-65,1292),(19,10,31),'rose',H)
 ball((side*255,-78,1245),(18,14,19),'gold',H,n=18)
 ball((side*255,-87,1245),(12,9,12),'iris',H,n=16)
part('Nova_Hair')
# A continuous, hollowed bob extending behind the ears.
bob=[(1082,81,74,106,.35),(1102,168,128,84,.2),(1142,247,183,43,-.04),(1200,296,217,16,-.17),(1260,308,233,10,-.23),(1336,298,230,4,-.34),(1420,281,219,0,-.46),(1502,257,215,-1,-.65),(1585,202,177,-3,-1.20),(1640,128,125,0,-1.50)]
shell=[]
for z,xr,yr,cy,opening in bob:
 row=[]
 for t in np.linspace(opening,pi-opening,65):
  swell=1+.014*cos(16*t+z/58)+.008*sin(26*t-z/41)
  row.append(mesh.add((xr*cos(t)*swell,cy+yr*sin(t)*swell,z),'bip_neck'))
 shell.append(row)
for a,b in zip(shell,shell[1:]):
 for j in range(len(a)-1):mesh.face([a[j],a[j+1],b[j+1],b[j]],'hair')
ball((0,57,1372),(247,205,259),'shade',H,n=40)
for side in [-1,1]:
 for i in range(8):
  phi=-.22+i*.23
  def lock(z,xr,yr,offset,r):
   a=phi+offset
   return (side*xr*cos(a),yr*sin(a)+8,z,r)
  strand([lock(1554,207,160,-.25,35),lock(1440,259,204,-.13,52),lock(1310,283,222,-.04,54),lock(1182,267,196,.04,41),lock(1116+15*sin(i*3),193,148,.09,26),lock(1098+15*cos(i*2),122,116,.15,1)],['hair','ginger','hair','hair'][i%4],H,.66,16,5,axis=(side*cos(phi),sin(phi),0))
 strand([(side*174,-120,1522,33),(side*212,-138,1433,38),(side*225,-134,1338,26),(side*214,-119,1233,18),(side*247,-94,1168,2)],'hair',H,.78,18)
 strand([(side*206,-151,1448,2),(side*216,-164,1394,4),(side*224,-153,1309,1)],'copper',H,.5)
# Overlapping tapered locks with a deep side part.
for path,m,depth in [
 ([(89,-115,1608,45),(-32,-190,1560,57),(-150,-172,1507,64),(-246,-98,1431,46),(-300,-58,1333,2)],'hair',1),
 ([(85,-188,1600,42),(-4,-237,1533,50),(-110,-235,1464,47),(-212,-191,1423,41),(-276,-139,1459,2)],'ginger',.78),
 ([(100,-180,1608,22),(55,-227,1537,35),(-8,-246,1477,34),(-93,-252,1438,24),(-150,-238,1452,1)],'hair',.73),
 ([(86,-161,1598,20),(135,-188,1545,46),(197,-174,1479,42),(240,-134,1419,27),(257,-114,1365,1)],'hair',1.12),
 ([(118,-135,1597,16),(178,-147,1523,29),(249,-108,1457,35),(283,-70,1366,3)],'ginger',.92),
 ([(85,-181,1582,3),(91,-222,1540,8),(58,-252,1490,5),(20,-267,1467,1)],'ginger',.69)
 ]:strand(path,m,H,depth,18,6)
strand([(55,-238,1572,1),(-30,-277,1511,4),(-122,-269,1456,6),(-217,-217,1431,1)],'copper',H,.4)
strand([(117,-235,1552,1),(153,-234,1512,4),(205,-215,1459,1)],'copper',H,.45)
# Interleaved rear layers wrap the nape; vary the tips to avoid a straight seam.
for i in range(-4,5):
 a=i*.184
 def rear(rad,z,offset,w):
  return (sin(a+offset)*rad*1.17,cos(a+offset)*rad,z,w)
 strand([rear(184,1612,-.12,20),rear(237,1504,-.055,46),rear(252,1377,.015,50),rear(247,1268,.03,47),rear(215,1169,.08,40),rear(184,1126+8*sin(i*2),.16,25),rear(137,1093+6*cos(i*2),.25,1)],'hair' if i%3 else 'ginger',H,.55,14,5,axis=(sin(a),cos(a),0))

# Swept curls and luminous edge locks.
for d in [-1,1]:
 strand([(d*183,-164,1516,18),(d*209,-182,1442,40),(d*277,-163,1386,27),(d*326,-122,1389,15),(d*335,-104,1429,1)],'ginger',H,.77,16,6)
 strand([(d*193,-198,1475,1),(d*222,-208,1425,4),(d*275,-184,1392,4),(d*316,-146,1391,1)],'copper',H,.45)
 strand([(d*244,-108,1443,12),(d*280,-118,1352,33),(d*310,-102,1275,29),(d*277,-122,1190,22),(d*211,-155,1174,12),(d*176,-151,1206,1)],'ginger',H,.92,16,6)
 strand([(d*245,-115,1383,10),(d*272,-165,1329,23),(d*233,-168,1256,15),(d*196,-162,1247,1)],'hair',H,.82,16,5)
 strand([(d*296,-74,1310,7),(d*348,-71,1290,11),(d*364,-55,1338,6),(d*348,-46,1365,1)],'ginger',H,.78)
def star(x,y,z,r,w):
 center=mesh.add((x,y-r*.42,z),w)
 back=mesh.add((x,y+6,z),w)
 ring=[]
 for j in range(10):
  a=pi/2+j*pi/5;rr=r*(1 if j%2==0 else .48)
  ring.append(mesh.add((x+cos(a)*rr,y,z+sin(a)*rr),w))
 for i,k in enumerate(ring):
  mesh.face([center,k,ring[(i+1)%10]],'gold' if i%2 else 'brass')
  mesh.face([back,ring[(i+1)%10],k],'brass')
strand([(96,-219,1550,14),(27,-254,1492,31),(-35,-267,1438,24),(-93,-255,1418,13),(-136,-234,1437,1)],'ginger',H,.72,18,5)
strand([(54,-266,1506,1),(3,-282,1463,4),(-54,-281,1427,3),(-104,-259,1420,1)],'copper',H,.42)
star(196,-235,1461,48,H)
part('Nova_FlightCap')
ctr=(0,-8,1574);rot=(-.018,-.042,0)
def cap(p):return V(ctr)+Euler(rot).to_matrix()@V(p)
def crown(profile,m):lathe(profile,m,H,64,ctr,rot)
crown([(-22,258,228),(-16,276,245),(5,288,258),(59,291,259),(80,289,243)],'cap')
crown([(-16,280,252),(-10,282,254),(25,294,263),(36,292,262)],'leather')
crown([(36,286,250),(53,308,267),(82,331,288),(118,338,299),(139,324,285),(163,263,237),(186,194,180),(203,102,120),(209,18,25)],'teal')
crown([(123,337,297),(126,337,298),(131,335,296)],'gold')
crown([(49,304,266),(53,310,271),(57,313,274)],'gold')
# A swept visor with a rounded gold lip.
visor=[]
for a in np.linspace(-1.42,1.42,50):
 q=cos(a)
 def edge(t,z):return cap((sin(a)*(282+24*t),-244*q-99*q*t,-2-42*q*t-14*(1-q)-11*sin(a*2)**2+z))
 visor.append([mesh.add(edge(t,z),H) for t,z in [(0,-6),(.76,-5),(1,0),(.97,6),(.64,10),(0,11)]])
for a,b in zip(visor,visor[1:]):
 for j in range(6):
  k=(j+1)%6;mesh.face([a[j],b[j],b[k],a[k]],'brass' if j==2 else 'leather')
for sign in [-1,1]:
 strand([(*cap((sign*1,-264,11)),5),(*cap((sign*117,-243,17)),6),(*cap((sign*198,-201,25)),6),(*cap((sign*264,-106,44)),6)],'gold',H)
 ball(cap((sign*261,-108,35)),(16,13,16),'gold',H)
 for j in range(3):
  strand([(*cap((sign*29,-297,80-j*12)),7),(*cap((sign*(63-j*8),-287,88-j*13)),10),(*cap((sign*(109-j*12),-282,118-j*16)),1)],'gold',H)
ball(cap((0,-294,87)),(46,23,47),'brass',H,rot)
ball(cap((0,-310,87)),(40,10,41),'cap',H,rot)
for i in range(8):
 a=i*pi/4
 strand([(*cap((12*cos(a),-319,87+12*sin(a))),10),(*cap((25*cos(a),-321,87+25*sin(a))),7),(*cap(((52 if i%2==0 else 32)*cos(a),-320,87+(52 if i%2==0 else 32)*sin(a))),.7)],'gold',H,1,9,3)
ball(cap((0,-327,87)),(20,10,20),'gold',H,rot)
ball(cap((0,-336,87)),(15,7,16),'iris',H,rot)

# Double twisted cap cord and compass rim.
for phase in [0,pi]:
 path=[]
 for a in np.linspace(-1.15,1.15,65):
  path.append((*cap((292*sin(a),-269*cos(a)-3*sin(56*a+phase),24+4*cos(a)+3.4*cos(56*a+phase))),4.4))
 strand(path,'gold',H,1,8,1)
strand([(*cap((42*cos(a),-320,87+42*sin(a))),4) for a in np.linspace(0,2*pi,48)],'gold',H,1,8,1)
# One uniform scale driver per axis on the three head pieces. Keep the chin in contact with the neck.
top=max(v[2] for v in mesh.v)
for p in parts:
 p.v=[(.955*x,.925*y,1103+(z-1103)*550.5/(top-1103)) for x,y,z in p.v]
print('REST HEIGHT',max(v[2] for v in mesh.v),'HEAD',max(v[2] for v in mesh.v)-1103,'RATIO',(max(v[2] for v in mesh.v)-2)/550.5)
part('Nova_Jacket')
def torso(z):
 return mix(R,B,(z-625)/172) if z<810 else mix(B,T,(z-810)/143)
lathe([(521,185,141),(539,199,147),(555,198,143),(626,160,114),(680,135,107),(769,126,95),(872,148,107),(958,187,114),(1008,202,104),(1032,176,94),(1051,103,77)],'teal',torso,36,(0,-27,0))
band(533,199,149,14,'leather',R)
# Separate tailored overskirt panels and rolled piping.
for left,right in [(-1.58,-.49),(-.44,.44),(.49,1.58),(1.579,3.14159),(3.14159,4.704)]:
 rr=[]
 for z0,rx0,ry0 in [(498,223,163),(508,225,165),(521,220,160),(616,166,126),(644,158,119)]:
  row=[]
  for a0 in np.linspace(left,right,15):
   zz=z0+14*curve((535-z0)/30)*sin(a0)**2
   row.append(mesh.add((rx0*sin(a0),-27-ry0*cos(a0),zz),R))
  rr.append(row)
 for j,(a,b) in enumerate(zip(rr,rr[1:])):
  for i in range(len(a)-1):mesh.face([a[i],a[i+1],b[i+1],b[i]],'gold' if j==0 or i in [0,13] else 'teal')
 for i in [0,14]:
  strand([(*mesh.v[row[i]],3.2) for row in rr],'gold',R,1,9,2)

band(548,194,145,10,'teal',R)
# Back yoke, brass buttons and the small embroidered North Star.
for side in [-1,1]:
 strand([(0,89,908,3),(side*58,79,946,3),(side*116,61,977,3),(side*164,33,985,2)],'gold',T)
 strand([(side*67,85,671,3),(side*79,55,751,3),(side*94,59,839,3),(side*115,65,954,3)],'gold',B)
 ball((side*57,84,662),(9,6,9),'gold',R,n=14)
strand([(39*cos(t),87,961+39*sin(t),3.5) for t in np.linspace(0,2*pi,30)],'gold',T,1,8,2)
for j in range(8):
 a0=j*pi/4
 rr=48 if j%2==0 else 26
 strand([(0,89,961,6),(12*cos(a0),90,961+12*sin(a0),8),(rr*cos(a0),89,961+rr*sin(a0),1)],'gold',T,.72,9,3)
ball((0,90,961),(12,7,12),'iris',T,n=14)

band(659,157,121,51,'belt',R)
ball((0,-149,659),(44,13,31),'gold',R)
ball((0,-160,659),(31,9,20),'belt',R)
def rounded_panel(outline,m,w):
 # Bevel the lapel by building an inset under the border.
 center=sum((V(p) for p in outline),V())/len(outline)
 loops=[]
 for t,delta in [(1,26),(1,0),(.93,-5),(.72,-9)]:
  loops.append([mesh.add(center+(V(p)-center)*t+V((0,delta,0)),w) for p in outline])
 surface(loops,m)
for sgn in [-1,1]:
 path=[(sgn*x,y,z) for x,y,z in [(113,-139,1037),(161,-107,988),(117,-140,947),(142,-134,923),(21,-152,820),(10,-159,832),(61,-159,970)]]
 if sgn>0:path.reverse()
 path=[(x,y+(3 if z>960 else 4),z) for x,y,z in path]
 rounded_panel(path,'ivory',T)
 strand([(sgn*147,-121,925,3),(sgn*111,-143,897,3),(sgn*56,-157,856,3),(sgn*17,-157,823,2)],'gold',T)
for h in [722,787]:
 for side in [-1,1]:
  ball((side*59,-126,h),(20,9,20),'brass',torso(h),n=16)
  ball((side*59,-135,h),(16,7,16),'gold',torso(h),n=16)
  star(side*59,-142,h,12,torso(h))
strand([(0,-139,989,102),(0,-141,911,57),(0,-141,855,3)],'ivory',T,.11)
band(1061,130,106,88,'red',T,0,-56)
strand([(-113,-120,1075,14),(-53,-162,1090,21),(28,-165,1081,20),(77,-152,1065,19),(117,-104,1069,11)],'red',T,.81)
strand([(-122,-83,1058,9),(-91,-140,1032,17),(-26,-153,1023,19),(76,-141,1043,12)],'red',T,.6)
strand([(-119,-97,1084,12),(-84,-138,1067,17),(0,-162,1047,18),(77,-141,1065,15),(120,-82,1072,12)],'red',T,.63)
strand([(87,-152,1044,12),(147,-177,988,43),(200,-158,935,27),(219,-143,883,2)],'red',T,.47)
strand([(91,-152,1028,16),(149,-181,955,3.6),(194,-163,918,3),(218,-144,882,1)],'orange',T,.55)
strand([(79,-141,1046,12),(177,-127,1080,39),(264,-119,1069,53),(326,-104,1000,2)],'red',T,.53)
strand([(122,-149,1028,3),(187,-149,1050,4),(259,-147,1040,3),(326,-107,1000,1)],'orange',T,.7)
ball((97,-161,1044),(36,24,34),'red',T)
strand([(92,-166,1075,8),(90,-185,1048,7),(105,-183,1018,4)],'orange',T,.42)
def buckle(cx,cy,cz,rx,rz,w):
 path=[]
 for t in np.linspace(0,2*pi,30):
  def squircle(a):return math.copysign(abs(a)**.43,a)
  path.append((cx+rx*squircle(cos(t)),cy,cz+rz*squircle(sin(t)),4))
 strand(path,'gold',w,1,8,2)
 strand([(cx+rx,cy-1,cz,3),(cx,cy-2,cz,3)],'gold',w)
for side in [-1,1]:
 strand([(side*116,-128,923,3),(side*121,-95,843,4),(side*103,-96,748,3),(side*92,-115,683,3)],'gold',B)

for h in [916,950]:ball((0,-153,h),(7,5,7),'gold',T,n=12)
buckle(0,-170,659,40,25,R)
# A compact dispatch pouch hangs on the front of the belt.
def panel(x,y,z,w,h,m):
 rounded_panel([(x+dx,y,z+dz) for dx,dz in [(-w,h-7),(-w,-h+8),(-w+7,-h),(w-8,-h),(w,-h+8),(w,h-7),(w-8,h),(-w+8,h)]],m,R)
panel(125,-146,604,47,54,'belt')
panel(125,-156,610,42,50,'leather')
panel(125,-166,636,44,25,'leather')
panel(125,-174,605,12,29,'belt')
buckle(125,-186,612,16,14,R)
for dx in [-31,31]:ball((125+dx,-171,627),(4,4,4),'gold',R,n=10)
part('Nova_Neck')

lathe([(989,69,58,0,-59),(1042,65,54,0,-59),(1080,60,52,0,-46),(1138,64,58,0,-24),(1188,72,65,0,-23)],'skin',lambda z:mix(T,H,(z-1042)/97))
part('Nova_Sleeves')
for side,sign in [('L',1),('R',-1)]:
 u='bip_arm'+side+'02';l='bip_arm'+side+'03'
 def armw(x):return mix(T,u,(x-130)/102) if x<290 else mix(u,l,(x-333)/108)
 def sleeve(p,m,weight):
  lathe([(x,r,r,0,y) for x,r,y in p],m,weight,24,(0,0,1005),(0,sign*pi/2,0))
 sleeve([(110,49,-18),(151,82,-14),(195,90,-6),(232,84,-3),(274,73,-3),(333,60,-4),(390,57,-5),(446,56,-8),(521,49,-15),(552,41,-18)],'teal',armw)
 sleeve([(230,88,-4),(245,86,-3),(259,81,-3)],'cap',u)
 sleeve([(244,87,-3),(252,85,-3)],'mint',u)
 sleeve([(233,89,-4),(241,88,-3)],'gold',u)
 ball((sign*199,-87,1010),(33,14,27),'brass',u,n=16)
 ball((sign*199,-96,1010),(26,12,22),'gold',u,n=18)
 for x in [473,493]:sleeve([(x,57,-12),(x+10,56,-12)],'gold',l)
 sleeve([(514,52,-15),(522,57,-16),(549,55,-18),(556,47,-19)],'ivory',l)
 sleeve([(541,57,-18),(548,56,-19)],'gold',l)
part('Nova_Trousers')
ball((0,-27,484),(189,115,77),'navy',R)
for side,sign in [('L',1),('R',-1)]:
 u='bip_leg'+side+'01';l='bip_leg'+side+'02';foot='bip_foot'+side+'01'
 def legw(z):return mix(l,u,(z-254)/110) if z<379 else mix(u,R,(z-379)/127)
 cx=sign*124
 lathe([(157,64,66),(253,66,71),(270,79,82),(292,85,86),(316,80,80),(353,89,93),(397,95,89),(481,91,93),(517,64,77)],'navy',legw,26,(cx,-32,0))
 lathe([(94,79,87),(142,76,79),(202,72,77),(234,81,85)],'leather',lambda z:mix(foot,l,(z-93)/83),24,(cx,-34,0))
 ball((cx,-106,310),(51,17,52),'navy',l,n=18)
 band(233,87,91,33,'belt',l,cx,-34)
 band(248,88,92,5,'brass',l,cx,-34)
 band(218,87,92,4,'brass',l,cx,-34)
 band(200,78,85,12,'belt',l,cx,-34)
 buckle(cx,-131,231,30,19,l)
 for dx in [-58,58]:ball((cx+dx,-104,231),(6,5,6),'gold',l,n=10)
 ball((cx,-100,91),(91,150,83),'leather',foot,n=24)
 lathe([(2,81,141),(10,91,150),(46,94,155),(55,92,153)],'sole',foot,30,(cx,-100,0))
 band(51,95,157,10,'brass',foot,cx,-100)
 for t in np.linspace(-1.39,1.39,15):
  strand([(cx+95*sin(t+da),-100-158*cos(t+da),53,2.2) for da in [-.06,.06]],'gold',foot,1,8,3,(0,0,1))
 for k in range(2):
  ball((cx,-164+38*k,151+13*k),(62,11,8),'brass',foot,n=14)

 for j in range(3):
  y=-192+29*j
  for sign2 in [-1,1]:
   def height(dx,dy):return 91+83*math.sqrt(max(0,1-(dx/91)**2-((dy+100)/150)**2))
   ball((cx+sign2*42,y,height(42,y)+3),(8,8,6),'brass',foot,n=12)
   strand([(cx+sign2*42,y,height(42,y)+5,4),(cx,y+8,height(0,y+8)+4,5),(cx-sign2*42,y+16,height(42,y+16)+3,4)],'belt',foot,1,8,4,(0,0,1))
def hand(side,sign):
 part('Nova_Glove_'+side)
 pre='bip_hand'+side+'_'
 def joint(k):
  p=rig.matrix_world@rig.data.bones[pre+k].head_local
  return np.array([sign*p.x,p.y,p.z])*1000
 wrist=joint('base')
 digits=[]
 for i,d in enumerate(['index','middle','ring','pinky','thumb']):
  a=joint(d+'01');b=joint(d+'02')
  end=b+(b-a)/np.linalg.norm(b-a)*[21,25,21,14,15][i]
  if i==4:end=b+np.array([3,-5,-2])
  digits.append((d,a,b,end,[10.7,11,10.3,9.9,12.8][i]))
 print(side,'digits',[(d,a.round().tolist(),b.round().tolist()) for d,a,b,_,_ in digits])
 def sphere(p,c,r):return (np.linalg.norm((p-c)/r,axis=-1)-1)*min(r)
 def capsule(p,a,b,r1,r2):
  v=np.subtract(b,a);t=np.clip(((p-a)*v).sum(-1)/(v@v),0,1)
  return np.linalg.norm(p-(a+t[...,None]*v),axis=-1)-r1-(r2-r1)*t
 def union(a,b,k):return np.minimum(a,b)-np.maximum(0,k-np.abs(a-b))**2/(4*k)
 def field(p,all=False):
  palm=sphere(p,[606,-21,1012],[50,54,29])
  palm=union(palm,capsule(p,[534,-19,1005],[604,-22,1013],31,32),12)
  palm=union(palm,sphere(p,[635,-19,1020],[24,56,19]),11)
  palm=union(palm,sphere(p,[614,-55,1005],[35,31,25]),10)
  fields=[palm];res=palm
  for d,a,b,e,r in digits:
   f=union(capsule(p,a-(b-a)*.43,b,r*1.13,r),capsule(p,b,e,r,r*.89),3)
   fields.append(f);res=union(res,f,2.3 if d!='thumb' else 8)
  return np.stack(fields,axis=-1) if all else res
 step=4.25
 origin=np.array([486,-173,925])
 grid=np.mgrid[0:66,0:57,0:46].transpose(1,2,3,0)
 values=field(grid*step+origin)
 vertices=collections.defaultdict(list);quads=[]
 for dim in range(3):
  unit=np.eye(3,dtype=int)[dim]
  a,b=np.roll(unit,1),np.roll(unit,2)
  for q in np.argwhere(np.diff(values<0,axis=dim)):
   x=values[tuple(q)];y=values[tuple(q+unit)]
   pt=q+unit*(x/(x-y))
   cells=[tuple(i) for i in (q,q-a,q-a-b,q-b)]
   for i in cells:vertices[i].append(pt)
   if (x>0)==(sign==1):cells.reverse()
   quads.append(cells)
 coords=np.array([np.mean(ps,axis=0) for ps in vertices.values()])*step+origin
 ind={k:i for i,k in enumerate(vertices)}
 quads=[[ind[k] for k in q] for q in quads]
 adj=collections.defaultdict(set)
 for q in quads:
  for i,j in zip(q,q[1:]+q[:1]):adj[i].add(j);adj[j].add(i)
 for k in range(2):coords=np.array([.44*p+.56*coords[list(adj[i])].mean(0) for i,p in enumerate(coords)])
 D=field(coords,True)
 for p,row in zip(coords,D):
  i=1+np.argmin(row[1:])
  w={pre+'base':1.}
  if i:
   d,a,b,e,r=digits[i-1]
   v=b-a;t=(p-a)@v/(v@v)
   u=np.clip((t+.65)/1.36,0,1) if d!='thumb' else np.clip((t+.74)/1.6,0,1)
   v=np.clip((t-.5)/1.06,0,1)
   w={pre+'base':1-u,pre+d+'01':u*(1-v),pre+d+'02':u*v}
  mesh.add(p*[sign,1,1],w)
 for q in quads:mesh.face(q,'glove')
 # Diffuse weights along the glove surface, never across the space between fingers.
 keys=list(dict.fromkeys(k for w in mesh.w for k in w))
 weights=np.array([[w.get(k,0) for k in keys] for w in mesh.w])
 edges=np.array([(i,j) for i,vs in adj.items() for j in vs])
 deg=np.bincount(edges[:,0])[:,None]
 for _ in range(16):
  acc=np.zeros_like(weights)
  np.add.at(acc,edges[:,0],weights[edges[:,1]])
  weights=.24*weights+.76*acc/deg
 for i,row in enumerate(weights):
  top=np.argsort(-row)[:4]
  mesh.w[i]={keys[j]:float(row[j]/row[top].sum()) for j in top if row[j]>1e-8}

hand('L',1);hand('R',-1)
for p in parts:p.finish()
for b in bpy.data.actions:b.use_fake_user=True
bpy.context.view_layer.update()
bpy.data.orphans_purge(do_recursive=True)
print('FACE COUNT',skull_count,flush=True)
(folder/'face-count.txt').write_text(str(skull_count))
exec((folder/'material.py').read_text('utf-8-sig'))
