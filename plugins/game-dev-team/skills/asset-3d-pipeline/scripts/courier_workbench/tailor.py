"""Rest-space corrections for the Courier v2 skeleton, in metres."""
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from math import isfinite

SPINE = {'Spine', 'Spine01', 'Spine02'}
JOINTS = {'LeftArm','RightArm','LeftForeArm','RightForeArm',
          'RightUpLeg','LeftUpLeg','LeftLeg','RightLeg'}


def smooth(t):
    t = min(1.,max(0.,t))
    return t*t*(3-2*t)


def weights(obj, arm, mix, joints=JOINTS):
    """Repair invalid influences, pair split vertices and soften joint transitions."""
    groups = {g.index:g for g in obj.vertex_groups if g.name in arm.data.bones}
    if any(g.lock_weight for g in groups.values()):
        raise ValueError("Locked weights")
    edges = [set() for _ in obj.data.vertices]
    for edge in obj.data.edges:
        a,b = edge.vertices
        edges[a].add(b)
        edges[b].add(a)
    original = []
    clusters = {}
    for v in obj.data.vertices:
        row = {g.group:g.weight for g in v.groups if g.group in groups and g.weight>0}
        if not row or not all(map(isfinite,row.values())):
            raise ValueError(f"Missing skin at {obj.name} vertex {v.index}")
        original.append(row)
        clusters.setdefault(tuple(round(c,6) for c in v.co),[]).append(v.index)
    changed = softened = 0
    for cluster in clusters.values():
        # Never mix unrelated overlapping shells or the fingers.
        main = {max(original[i],key=original[i].get) for i in cluster}
        near = len(main)==1 and groups[next(iter(main))].name in joints
        for i in cluster:
            row = original[i]
            keys = set(row)
            target = row
            if near and mix and len(keys)>1 and all(groups[k].name in joints for k in keys):
                nbr = sorted({j for n in cluster for j in edges[n] if set(original[j])==keys})
                if nbr:
                    target = {k:(1-mix)*row[k]+mix*sum(original[j][k] for j in nbr)/len(nbr) for k in keys}
                    softened += 1
            keep = sorted(target,key=lambda k:(-target[k],k))[:4]
            total = sum(target[k] for k in keep)
            if len(row)<=4 and all(abs(target[k]/total-row[k])<1e-6 for k in keep):
                continue
            for k in keys-set(keep):
                groups[k].remove([i])
            for k in keep:
                groups[k].add([i],target[k]/total,'REPLACE')
            changed += 1
    return dict(changed=changed, jointSamples=softened, mix=mix)


def body_shape(body,arm,width):
    """Blend a torso-only correction into unmodified hips and shoulders."""
    to_arm = arm.matrix_world.inverted() @ body.matrix_world
    to_body = to_arm.inverted()
    coords = [to_arm @ v.co for v in body.data.vertices]
    ring = sorted(abs(p.x) for p in coords if 1.135<p.z<1.24 and abs(p.x)<.23)
    if len(ring)<20:
        raise ValueError("Cannot measure torso")
    radius = ring[int(.97*len(ring))]
    if not .085<radius<.195:
        raise ValueError("Torso outside calibration range")
    # Preserve the 183.71 mm reference radius inside a 1% dead band.
    ratio = .18371/radius
    scale = min(1.06,max(.94, (1 if abs(ratio-1)<.01 else ratio)*width))
    for v,p in zip(body.data.vertices,coords):
        mask = smooth((p.z-.98)/.16)*smooth((1.41-p.z)/.16)*smooth((.225-abs(p.x))/.07)
        p.x *= 1+(scale-1)*mask
        v.co = to_body @ p
    body.data.update()
    return dict(radiusMm=radius*1000,scale=scale)


def drape(body,arm,kit,strength,waist_only=False):
    """Move whole harness sections, keeping stitching and raised trim together."""
    to_arm = arm.matrix_world.inverted() @ body.matrix_world
    coords = [to_arm @ v.co for v in body.data.vertices]
    ids = {v.index for v in body.data.vertices
           if body.vertex_groups[max(v.groups,key=lambda g:g.weight).group].name in SPINE}
    faces = [tuple(p.vertices) for p in body.data.polygons if all(i in ids for i in p.vertices)]
    if len(faces)<30:
        raise ValueError('No torso surface')
    tree = BVHTree.FromPolygons(coords,faces)
    strap = next(o for o in kit if o.name=='NP.Harness')
    # night_post.loft writes four corners per cross-section, from back to front.
    vs = strap.data.vertices
    centers = [sum((vs[j].co for j in range(i,i+4)),Vector())/4 for i in range(0,len(vs),4)]
    def distance(p):
        q,n,_,d = tree.find_nearest(p)
        return d if (p-q).dot(n)>=0 else -d
    shifts = []
    for p in centers:
        q,n,_,d = tree.find_nearest(p)
        delta = q+n*.013-p
        delta = delta.normalized()*min(.022,delta.length)
        shifts.append(delta*strength*smooth((1.43-p.z)/.10)*smooth((.12-p.y)/.085))
    for _ in range(3):
        shifts = [shifts[0]]+[(a+2*b+c)*.25 for a,b,c in zip(shifts,shifts[1:],shifts[2:])]+[shifts[-1]]
    if waist_only:
        # Keep the neckline and buckle at their authored locations.
        shifts=[v*smooth((1.244-p.z)/.092)*smooth((-.03-p.x)/.095)*.5
                for p,v in zip(centers,shifts)]
    def nearest(p):
        return min(range(len(centers)),key=lambda i:(centers[i]-p).length_squared)
    for obj in kit:
        if obj.name.startswith(('NP.Harness','NP.Seam')):
            size = 5 if obj.name.startswith('NP.Seam') else 4
            for v in obj.data.vertices:
                index = v.index//size+(15 if size==5 else 0)
                v.co += shifts[index]
        elif obj.name.startswith(('NP.Buckle','NP.Pin')) and obj.data.vertices[0].co.y<0:
            for v in obj.data.vertices:
                v.co += shifts[nearest(v.co)]
        else:
            continue
        obj.data.update()
    def stats(points):
        values = [distance(p)*1000 for p in points if p.y<.07 and p.z<1.38]
        return dict(samples=len(values),meanErrorMm=sum(abs(v-13) for v in values)/len(values),
                    minimumMm=min(values),maxMm=max(values))
    return dict(strength=strength,before=stats(centers),after=stats([p+d for p,d in zip(centers,shifts)]))


def guarded_weights(body,arm,mix,plan=None,joints=JOINTS):
    """Revert affected rest-space clusters until peak edge stretch stays within tolerance."""
    import bpy
    import numpy as np

    fixed = weights(body,arm,0)
    if not mix:
        return fixed
    def coordinates(obj):
        mesh=obj.data
        values=np.empty(len(mesh.vertices)*3,dtype=np.float32)
        mesh.vertices.foreach_get('co',values)
        # Distances are measured in metres. Translation is irrelevant.
        basis=np.asarray(obj.matrix_world.to_3x3(),dtype=np.float32)
        return values.reshape(-1,3) @ basis.T
    def poses():
        samples=[]
        for name in (plan if plan is not None else ('Walk','Run')):
            action=bpy.data.actions[name]
            arm.animation_data.action=action
            frames = plan[name] if plan is not None else range(round(action.frame_range[0]),round(action.frame_range[1])+1)
            for frame in frames:
                bpy.context.scene.frame_set(frame)
                evaluated=body.evaluated_get(bpy.context.evaluated_depsgraph_get())
                samples.append(coordinates(evaluated))
        return np.stack(samples)
    rest=coordinates(body)
    _,cluster=np.unique(np.round(rest,6),axis=0,return_inverse=True)
    cluster=cluster.reshape(-1)
    saved=[{g.group:g.weight for g in v.groups} for v in body.data.vertices]
    before=poses()
    report=weights(body,arm,mix,joints)
    after=poses()
    changed=np.array([saved[i]!={g.group:g.weight for g in v.groups}
                      for i,v in enumerate(body.data.vertices)])
    edges=np.array([e.vertices[:] for e in body.data.edges],dtype=np.int32)
    a,b=edges[np.any(changed[edges],axis=1)].T
    if len(a)==0:
        return report
    length=np.linalg.norm(rest[a]-rest[b],axis=1)
    def peak(points):
        return np.max(np.linalg.norm(points[:,a]-points[:,b],axis=2),axis=0)-length
    original=peak(before)
    restored=np.zeros(len(rest),dtype=bool)
    for step in range(9):
        trial=peak(after)
        bad=trial>np.maximum(original+0.0001,0.0005)
        if not bad.any():
            break
        mask=changed & np.isin(cluster,np.concatenate((cluster[a[bad]],cluster[b[bad]])))
        if step==8 or not np.any(mask & ~restored):
            mask=changed
        after[:,mask]=before[:,mask]
        restored |= mask
    for i in np.flatnonzero(restored):
        for index,value in saved[i].items():
            body.vertex_groups[index].add([int(i)],value,'REPLACE')
    report.update(repaired=fixed['changed'],restored=int(restored.sum()),
                  kept=int((changed & ~restored).sum()),peakBeforeMm=float(original.max()*1000),
                  peakAfterMm=float(peak(after).max()*1000),samples=len(before))
    return report
