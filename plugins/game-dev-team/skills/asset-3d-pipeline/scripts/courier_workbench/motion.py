from mathutils import Vector
from mathutils.bvhtree import BVHTree
from math import pi,cos,sqrt
import bpy

def fit_run(arm,action,travel,roles=None,unit=1.0,paired=False):
    scene=bpy.context.scene
    arm.animation_data.action=action
    names=roles or {}
    def bone_of(key):
        return arm.pose.bones[names.get(key,key)]
    samples=[]
    for f in range(round(action.frame_range[0]),round(action.frame_range[1])+1):
        scene.frame_set(f)
        reach=[]
        if paired:
            for side in ('Right','Left'):
                shoulder,elbow,wrist=[bone_of(side+t).head.copy() for t in ('Arm','ForeArm','Hand')]
                radius=(elbow-shoulder).length+(wrist-elbow).length
                reach.append((wrist-shoulder,radius-.00012*unit))
        for side,sign in [('Right',-1),('Left',1)]:
            a,b,c=[bone_of(side+t) for t in ('Arm','ForeArm','Hand')]
            start,joint,end=[x.head.copy() for x in (a,b,c)]
            # Move the hand away from the curved front panel, preserving the orientation.
            across=(bone_of('LeftArm').head-bone_of('RightArm').head).normalized()
            up=(bone_of('LeftArm').head+bone_of('RightArm').head)*.5-bone_of('Spine').head
            back=up.cross(across).normalized()
            delta=(end-bone_of('Spine').head)/unit
            front=-delta.dot(back)
            ramp=(1+cos(pi*min(1,max(0,(.09-front)/.24))))*.5
            lateral=1.5-min(1,max(0,(front-.07)/.16))
            off=(across*sign*lateral-back).normalized()*travel*.001*ramp
            if paired:
                # Keep the relative grip of two hands by requesting one forward translation.
                # Add lift in the shoulder plane to leave the elbow bent.
                off=(up.normalized()*.70-back)*travel*.001
                # Project the common displacement into both reach spheres. An
                # independent clamp would pull the hands apart on a long reach.
                for _ in range(20):
                    valid=True
                    for vector,radius in reach:
                        point=vector+off
                        if point.length>radius:
                            off=point.normalized()*radius-vector
                            valid=False
                    if valid:
                        break
            u,v=(joint-start).length,(end-joint).length
            axis=(end+off-start).normalized()
            if min(u,v)<.0001*unit:
                raise ValueError('Degenerate arm')
            d=max(abs(u-v)+.00001*unit,min(u+v-.0001*unit,(end+off-start).length))
            x=(u*u-v*v+d*d)/(2*d)
            pole=(joint-start)-axis*(joint-start).dot(axis)
            mid=start+axis*x+pole.normalized()*sqrt(max(0,u*u-x*x))
            goal=start+axis*d
            da=(joint-start).rotation_difference(mid-start)
            db=(end-joint).rotation_difference(goal-mid)
            for bone,pre,post in ((a,None,da),(b,da,db),(c,db,None)):
                world=bone.matrix.to_quaternion()
                rest=world@bone.rotation_quaternion.inverted()
                q=(pre@rest if pre else rest).inverted()@(post@world if post else world)
                q.make_compatible(bone.rotation_quaternion)
                samples.append((bone.name,f,q.normalized()))
    for name,f,q in samples:
        b=arm.pose.bones[name];b.rotation_quaternion=q
        b.keyframe_insert('rotation_quaternion',frame=f,group=name)
    scene.frame_set(round(action.frame_range[0]))

def intersections(arm,body,actions):
    kit=[m for m in bpy.data.collections['Night Post'].objects if not m.name.startswith(('NP.Bracer','NP.Lozenge','NP.Stud'))]
    hands=set()
    for key in ['LeftHand','RightHand']:
        b=arm.data.bones[key]
        hands.add(key)
        hands.update(child.name for child in b.children_recursive)
    ids={v.index for v in body.data.vertices if body.vertex_groups[max(v.groups,key=lambda g:g.weight).group].name in hands}
    polys=[tuple(p.vertices) for p in body.data.polygons if all(i in ids for i in p.vertices)]
    if len(polys)<50 or not kit: raise ValueError('No hand or clothing sample')
    index={i:j for j,i in enumerate(ids)}
    indexed=[[index[i] for i in p] for p in polys]
    info={'handFaces':len(polys),'models':len(kit),'actions':{}}
    for key in actions:
        a=bpy.data.actions[key]
        arm.animation_data.action=a
        n=4 if key=='Run' else 1
        frames=[i/n for i in range(round(a.frame_range[0])*n,round(a.frame_range[1])*n+1)]
        hits={}
        for frame in frames:
            bpy.context.scene.frame_set(int(frame),subframe=frame%1)
            graph=bpy.context.evaluated_depsgraph_get()
            b=body.evaluated_get(graph)
            verts={i:b.matrix_world@b.data.vertices[i].co for i in ids}
            ht=BVHTree.FromPolygons(list(verts.values()),indexed)
            for obj in kit:
                m=obj.evaluated_get(graph)
                tree=BVHTree.FromPolygons([m.matrix_world@v.co for v in m.data.vertices],[tuple(p.vertices) for p in m.data.polygons])
                pairs=ht.overlap(tree)
                if pairs:hits.setdefault(obj.name,[]).append((frame,len(pairs)))
        info['actions'][key]={'frames':len(frames),'hits':hits}
        print('INTERSECT',key,len(frames),str(hits)[:280],flush=True)
    return info
