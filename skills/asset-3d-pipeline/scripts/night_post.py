"""Editable Night Post equipment for the AFTERLIGHT Courier v2 skeleton."""
bl_info = {"name":"AFTERLIGHT Night Post", "version":(1,0,0), "blender":(5,3,0),
           "category":"Object", "location":"View3D > Object > AFTERLIGHT Night Post"}
from math import cos, sin, pi, sqrt
import bpy
import bmesh
from mathutils import Vector, Matrix

# Linear colors. Keep material slots stable between the two geometry budgets.
PALETTE = {
    "Petrol": ((.026,.092,.102),.60,.06),
    "Fold": ((.069,.179,.175),.77,.02),
    "Shadow": ((.011,.027,.031),.68,.02),
    "Hide": ((.295,.102,.042),.55,.04),
    "Edge": ((.117,.035,.016),.68,.04),
    "Brass": ((.81,.403,.118),.35,.65),
    "Glint": ((1,.735,.314),.29,.54),
    "Glass": ((.013,.69,.594),.21,.21),
    "Map": ((.79,.547,.305),.84,0),
}
ROOT = 'Night Post'
REQUIRED = {'Spine','Spine01','Spine02','LeftForeArm','RightForeArm','RightLeg','LeftLeg'}

def validate(arm):
    if arm is None or arm.type != 'ARMATURE' or not REQUIRED.issubset(arm.data.bones.keys()):
        raise ValueError('Select the AFTERLIGHT Courier v2 armature')
    for name,expected in [('Spine',(0,.012,1.32)),('LeftForeArm',(.4,-.005,1.385)),
                          ('RightForeArm',(-.4,-.005,1.385)),('LeftLeg',(.125,-.008,.56))]:
        if (arm.data.bones[name].head_local-Vector(expected)).length>.015:
            raise ValueError('Rest skeleton outside the Courier profile: '+name)
    if bpy.data.collections.get(ROOT):
        raise ValueError('Night Post already exists. Use a clean copy for a new fit.')

def material(name):
    color,rough,metal=PALETTE[name]
    mat=bpy.data.materials.new("NP."+name)
    mat.use_nodes=True
    mat.diffuse_color=(*color,1)
    p=mat.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value=(*color,1)
    p.inputs["Metallic"].default_value=metal
    p.inputs["Roughness"].default_value=rough
    if name=='Glass':
        p.inputs['Emission Color'].default_value=(.005,.61,.54,1)
        p.inputs['Emission Strength'].default_value=.56
    return mat

def chest(v):
    t=max(0,min(2,(v.z-1.08)/.12))
    return {'Spine02':max(0,1-t),'Spine01':1-abs(t-1),'Spine':max(0,t-1)}

class Kit:
    def __init__(self,arm,low=False):
        validate(arm)
        self.arm=arm
        self.low=low
        self.mats={k:material(k) for k in PALETTE}
        self.collection=bpy.data.collections.new(ROOT)
        bpy.context.scene.collection.children.link(self.collection)
        self.objects=[]
        self.bone='Spine'

    def mesh(self,name,verts,faces,mat,bevel=0,smooth=False):
        data=bpy.data.meshes.new('NP.'+name)
        data.from_pydata(verts,[],faces)
        data.materials.append(self.mats[mat])
        data.update()
        bm=bmesh.new()
        bm.from_mesh(data)
        bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
        if bevel and not self.low:
            rims=[e for e in bm.edges if abs(e.verts[0].co.y-e.verts[1].co.y)<1e-6]
            bmesh.ops.bevel(bm,geom=rims,offset=bevel,segments=2,
                            affect='EDGES',clamp_overlap=True)
        bm.normal_update()
        bm.to_mesh(data)
        bm.free()
        data.update()
        obj=bpy.data.objects.new(data.name,data)
        self.collection.objects.link(obj)
        self.objects.append(obj)
        obj.parent=self.arm
        obj.modifiers.new("Skin","ARMATURE").object=self.arm
        for v in data.vertices:
            weights=chest(v.co) if self.bone=='chest' else {self.bone:1}
            for b,w in weights.items():
                if w>0:
                    group=obj.vertex_groups.get(b) or obj.vertex_groups.new(name=b)
                    group.add([v.index],w,'REPLACE')
        # Per-face planar UVs for the solid materials, independent of optional plugins.
        uv=data.uv_layers.new(name="Projection")
        for poly in data.polygons:
            poly.use_smooth=smooth
            axis=max(range(3),key=lambda i:abs(poly.normal[i]))
            for l in poly.loop_indices:
                p=data.vertices[data.loops[l].vertex_index].co
                uv.data[l].uv=(p[(axis+1)%3]*2,p[(axis+2)%3]*2)
        return obj

    def loft(self,name,rings,mat,bevel=0,smooth=False,close=True):
        n=len(rings[0])
        faces=[]
        for j in range(len(rings)-1 if close else len(rings)):
            for i in range(n):
                a=j*n+i;b=j*n+(i+1)%n
                size=len(rings)*n
                faces.append((a,b,(b+n)%size,(a+n)%size))
        if close:
            faces.extend([tuple(reversed(range(n))),tuple(range((len(rings)-1)*n,len(rings)*n))])
        return self.mesh(name,[v for ring in rings for v in ring],faces,mat,bevel,smooth)

    def panel(self,name,x,y,z,w,d,h,r,mat,tip=0,tilt=0):
        p=[]
        for i,(a,b) in enumerate([(1,1),(-1,1),(-1,-1),(1,-1)]):
            for j in range(2 if self.low else 5):
                ang=(i+j/(1 if self.low else 4))*pi/2
                p.append((a*(w/2-r)+r*cos(ang),b*(h/2-r)+r*sin(ang)))
            if i==2 and tip:p.append((0,-h/2-tip))
        def pt(u,v,t):
            return (x+u*cos(tilt)-v*sin(tilt),t,z+u*sin(tilt)+v*cos(tilt))
        return self.loft(name,[[pt(u,v,t) for u,v in p] for t in [y-d/2,y+d/2]],mat,min(.002,r*.32,d*.22) if w>.035 else 0)

    def tube(self,name,points,r,mat,n=8):
        p=[Vector(v) for v in points]
        rings=[]
        for i,c in enumerate(p):
            t=(p[min(i+1,len(p)-1)]-p[max(i-1,0)]).normalized()
            up=Vector((0,1,0)) if abs(t.y)<.95 else Vector((0,0,1))
            u=t.cross(up).normalized();v=t.cross(u)
            rings.append([c+r*(u*cos(2*pi*j/n)+v*sin(2*pi*j/n)) for j in range(n)])
        return self.loft(name,rings,mat,smooth=True)

    def harness(self):
        # One strap from lower back, around the ribs and over the shoulder.
        points=[
            (-.095,.156,1.148, 0,1,0),(-.158,.096,1.126,-.8,.5,0),
            (-.160,.023,1.121,-1,0,0),(-.157,-.079,1.128,-1,-.46,0),
            (-.136,-.143,1.15,-.52,-1,0),(-.079,-.154,1.18,0,-1,0),
            (-.028,-.149,1.214,0,-1,0),(.014,-.146,1.245,0,-1,0),
            (.063,-.156,1.292,0,-1,0),(.111,-.148,1.349,0,-1,0),
            (.138,-.124,1.408,0,-.87,.44),(.143,-.082,1.449,0,-.55,.79),
            (.142,-.026,1.464,0,0,1),(.136,.038,1.46,0,.2,1),
            (.117,.092,1.424,0,.79,.6),(.097,.132,1.351,0,1,0)]
        curve=[]
        steps=2 if self.low else 4
        for i in range(len(points)-1):
            a,b,c,d=[Vector(points[min(max(j,0),len(points)-1)]) for j in [i-1,i,i+1,i+2]]
            for k in range(steps):
                t=k/steps
                curve.append((2*b+(c-a)*t+(2*a-5*b+4*c-d)*t*t+(3*b-a-3*c+d)*t**3)*.5)
        curve.append(Vector(points[-1]))
        frame=[]
        for i,p in enumerate(curve):
            tangent=Vector((curve[min(i+1,len(curve)-1)]-curve[max(0,i-1)])[:3]).normalized()
            u=tangent.cross(Vector(p[3:])).normalized()
            frame.append((Vector(p[:3]),u,u.cross(tangent).normalized()))
        for name,mat,w,h,depth in [('Harness','Edge',.021,.0,.005),('Harness top','Hide',.018,.006,.0025)]:
            self.loft(name,[[p+u*(w*s)+n*(h+depth*t) for s,t in [(1,1),(-1,1),(-1,-1),(1,-1)]]
                            for p,u,n in frame],mat)
        if not self.low:
            for side in [-1,1]:
                self.tube('Seam',[p+u*(side*.015)+n*.0086 for p,u,n in frame[15:45]],.0007,'Map',5)

    def jewel(self,name,c,r,side):
        x,y,z=c
        for i in range(8):
            a=i*pi/4
            def pt(u,v,t):
                return (x+r*(cos(a)*u-sin(a)*v),y+side*r*t,z+r*(sin(a)*u+cos(a)*v))
            p=[pt(.08,-.20,0),pt(1 if i%2==0 else .63,0,.02),pt(.08,.20,0),
               pt(.26,0,.19),pt(.24,0,-.04)]
            self.mesh(name+'.Ray',p,[(0,1,3),(1,2,3),(2,0,3),(1,0,4),(2,1,4),(0,2,4)],'Brass')
        def circle(t,rad,n=8):
            return [(x+rad*r*cos(j*pi*2/n),y+side*r*t,z+rad*r*sin(j*pi*2/n)) for j in range(n)]
        self.loft(name+'.Bezel',[circle(.02,.35),circle(.17,.35),circle(.22,.30)],'Glint')
        self.loft(name+'.Crystal',[circle(.21,.292),circle(.35,.195),circle(.42,.045)],'Glass')

    def buckle(self,x,y,z,w,h,angle=0):
        def p(a,b):
            return (x+a*cos(angle)-b*sin(angle),y,z+a*sin(angle)+b*cos(angle))
        for a in [-1,1]:
            self.tube('Buckle',[p(a*w/2,-h/2),p(a*w/2,h/2)],.0036,'Brass')
            self.tube('Buckle',[p(-w/2,a*h/2),p(w/2,a*h/2)],.0036,'Brass')
        self.tube('Pin',[p(0,0),p(0,h/2)],.0021,'Glint')

    def pack(self):
        self.bone='Spine'
        self.panel('Case',0,.199,1.241,.277,.118,.274,.032,'Shadow')
        self.panel('Piping',0,.250,1.241,.279,.030,.277,.032,'Brass')
        self.panel('Pocket',0,.263,1.241,.266,.020,.265,.030,'Petrol')
        for s in [-1,1]:
            x=s*.073
            self.panel('Tab',x,.279,1.213,.033,.012,.191,.009,'Hide',.008)
            self.buckle(x,.289,1.188,.042,.043)
            if not self.low:
                for z in [1.139,1.154,1.220,1.235]:
                    self.tube('Rivet',[(x,.284,z),(x,.288,z)],.002,'Edge')
        self.panel('LidEdge',0,.282,1.328,.252,.025,.106,.012,'Edge',.073)
        self.panel('Lid',0,.294,1.332,.241,.012,.103,.010,'Hide',.070)
        if not self.low:
            self.tube('Gold thread',[(-.112,.301,1.366),(-.112,.301,1.289),(0,.301,1.222),(.112,.301,1.289),(.112,.301,1.366)],.0014,'Brass',6)
        self.jewel('Seal',(0,.304,1.263),.057,1)
        self.tube('Scroll',[(-.136,.210,1.405),(.136,.210,1.405)],.029,'Map',20)
        for s in [-1,1]:
            self.tube('Tie',[(s*.051,.210,1.405),(s*.080,.210,1.405)],.032,'Hide',16)
            if not self.low:
                curl=[]
                for i in range(46):
                    a=i*.34;r=.002+i*.0005
                    curl.append((s*.137,.210+cos(a)*r,1.405+sin(a)*r))
                self.tube('Rolled paper',curl,.0014,'Edge',5)
        for obj in self.objects:
            obj.data.transform(Matrix.Translation((0,-.036,0)))

    def scarf(self):
        self.bone='Spine'
        for j,(h,xr,yr,r,drop,mat) in enumerate([
            (1.407,.131,.137,.030,.065,'Petrol'),(1.444,.121,.118,.028,.049,'Fold'),
            (1.474,.104,.109,.021,.032,'Petrol')]):
            rings=[]
            n=20 if self.low else 36
            for i in range(n):
                a=2*pi*i/n
                ring=[]
                for k in range(10):
                    b=2*pi*k/10
                    y=sin(a)*(yr+r*cos(b))
                    z=h+sin(b)*r-drop*max(0,-sin(a))**4+.009*cos(a)*(1 if j%2 else -1)
                    ring.append((cos(a)*(xr+r*cos(b)),y,z))
                rings.append(ring)
            self.loft('Cowl',rings,mat,smooth=True,close=False)
        self.jewel('Compass',(0,-.173,1.365),.062,-1)
        self.bone='chest'
        self.harness()
        self.buckle(.062,-.168,1.291,.048,.042,-.77)

    def cuffs(self):
        n=12 if self.low else 22
        for s in [-1,1]:
            for arm in [True,False]:
                self.bone=('Left' if s==1 else 'Right')+('ForeArm' if arm else 'Leg')
                def ring(t,extra):
                    pts=[]
                    for i in range(n):
                        a=i*2*pi/n
                        if arm:
                            radius=.052-.003*t+extra
                            p=(s*(.438+.096*t),.009-.023*t+radius*cos(a),1.383+radius*sin(a))
                        else:
                            p=(s*.157+(.079+extra)*cos(a),.036+(.088+extra)*sin(a),.275+.079*t)
                        pts.append(p)
                    return pts
                for start,end,extra,mat in [(0,1,0,'Petrol'),(-.01,.084,.004,'Brass'),(.91,1.012,.004,'Brass')]:
                    self.loft('Bracer' if arm else 'Spat',
                              [ring(start,-.009),ring(start,extra),ring(end,extra),ring(end,-.009)],mat,smooth=True,close=False)
                if arm:
                    self.panel('Lozenge',s*.486,-.056,1.383,.025,.009,.025,.002,'Brass',0,pi/4)
                    self.panel('Stud',s*.486,-.063,1.383,.012,.006,.012,.002,'Glint',0,pi/4)

    def build(self):
        self.pack()
        self.scarf()
        self.cuffs()
        return self.objects

class NIGHTPOST_OT_build(bpy.types.Operator):
    bl_idname='object.night_post'
    bl_label='AFTERLIGHT Night Post'
    bl_options={'REGISTER','UNDO'}
    low: bpy.props.BoolProperty(name='Low detail',default=False)
    def execute(self,context):
        try:
            Kit(context.active_object,self.low).build()
        except ValueError as e:
            self.report({'ERROR'},str(e))
            return {'CANCELLED'}
        return {'FINISHED'}

def menu(self,context):
    self.layout.operator('object.night_post')

def register():
    bpy.utils.register_class(NIGHTPOST_OT_build)
    bpy.types.VIEW3D_MT_object.append(menu)

def unregister():
    bpy.types.VIEW3D_MT_object.remove(menu)
    bpy.utils.unregister_class(NIGHTPOST_OT_build)

if __name__=='__main__':
    register()
