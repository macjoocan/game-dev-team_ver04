"""Bounded, non-destructive adjustments to a single, already skinned humanoid."""
import json
import math
import re
import struct

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import motion
import skeleton
import tailor


def metadata(path):
    with path.open('rb') as f:
        magic,version,size,n,kind=struct.unpack('<4sIIII',f.read(20))
        if magic!=b'glTF' or version!=2 or size!=path.stat().st_size or kind!=0x4E4F534A or n>size-20:
            raise ValueError("Expected glTF 2.0 binary")
        doc=json.loads(f.read(n))
    return dict(meshes=sum('mesh' in x for x in doc.get('nodes',[])),
                skinned=sum('skin' in x for x in doc.get('nodes',[])),
                clips=[a.get('name','') for a in doc.get('animations',[])],
                morphs=sum(len(m['primitives'][0].get('targets',[])) for m in doc.get('meshes',[])),
                joints=max([len(s['joints']) for s in doc.get('skins',[])]+[0]))


def sample_plan(arm,body):
    actions=[]
    for act in bpy.data.actions:
        if any(slot.target_id_type=='OBJECT' for slot in act.slots):
            actions.append(act)
    if not actions:
        return {}
    limit=min(120,max(2,2500000//len(body.data.vertices)))
    if len(actions)*2>limit:
        return {}
    per=min(32,limit//len(actions))
    plan={}
    for a in actions:
        start,end=map(round,a.frame_range)
        plan[a.name]=sorted({round(start+(end-start)*i/(per-1)) for i in range(per)})
    return plan


def dominant(obj):
    names=[g.name for g in obj.vertex_groups]
    return [names[max(v.groups,key=lambda g:g.weight).group] if v.groups else None for v in obj.data.vertices]


def measure(arm,body,roles):
    def pos(key):
        return arm.matrix_world@arm.data.bones[roles[key]].head_local
    # Hip roots sometimes sit on the ground. Use the anatomical hip midpoint.
    base=(pos('LeftUpLeg')+pos('RightUpLeg'))*.5
    shoulder=(pos('LeftArm')+pos('RightArm'))*.5
    along=shoulder-base
    lateral=pos('LeftArm')-pos('RightArm')
    axis=along.normalized()
    lateral-=axis*lateral.dot(axis)
    points=[body.matrix_world@v.co for v in body.data.vertices]
    spans=[(p-base).dot(axis) for p in points]
    height=max(spans)-min(spans)
    if along.length<1e-6 or lateral.length<1e-6 or height<along.length or not math.isfinite(height):
        raise ValueError('Degenerate humanoid measurements')
    return base,axis,lateral.normalized(),along.length,height


def fit_body(obj,frame,factor):
    if factor==1:
        return 0
    if obj.data.shape_keys or obj.data.users>1:
        raise ValueError('Width edits require a single-user mesh without shape keys')
    base,axis,side,span,height=frame
    inverse=obj.matrix_world.inverted()
    changed=0
    for v in obj.data.vertices:
        p=obj.matrix_world@v.co
        t=(p-base).dot(axis)/span
        w=(p-base).dot(side)
        mask=tailor.smooth(t*4)*tailor.smooth((1-t)*3)*tailor.smooth((.17-abs(w)/height)/.05)
        if mask>0:
            v.co=inverse@(p+side*((factor-1)*w*mask))
            changed+=1
    return changed


def conform(body,obj,height,strength):
    # Limit proximity edits to a narrow band. Keep remote and loose parts intact.
    if obj.data.shape_keys or obj.data.users>1:
        return {'skipped':'shared geometry or shape keys'}
    surface=BVHTree.FromPolygons([body.matrix_world@v.co for v in body.data.vertices],
                                 [p.vertices[:] for p in body.data.polygons])
    target=.003*height
    inv=obj.matrix_world.inverted()
    vertices=[obj.matrix_world@v.co for v in obj.data.vertices]
    offsets=[]
    for p in vertices:
        q,n,_,dist=surface.find_nearest(p)
        offset=Vector()
        if q is not None and dist<.018*height:
            delta=target-(p-q).dot(n)
            offset=n*max(-target,min(target,delta))*strength*tailor.smooth((.018*height-dist)/(.009*height))
        offsets.append(offset)
    # Share displacement across split UV edges.
    groups={}
    for i,p in enumerate(vertices):
        groups.setdefault(tuple(round(c/height,6) for c in p),[]).append(i)
    for ids in groups.values():
        avg=sum((offsets[i] for i in ids),Vector())/len(ids)
        for i in ids:
            offsets[i]=avg
    for v,p,d in zip(obj.data.vertices,vertices,offsets):
        if d.length>0:
            v.co=inv@(p+d)
    obj.data.update()
    return dict(changed=sum(v.length>0 for v in offsets),maxOffsetMm=1000*max(v.length for v in offsets))


def contacts(arm,body,clothes,roles,plan):
    hands=set()
    for key in ('LeftHand','RightHand'):
        b=arm.data.bones[roles[key]]
        hands.update([b.name]+[c.name for c in b.children_recursive])
    labels=dominant(body)
    torso={roles[k] for k in ('Chest','Hips','Spine') if k in roles}
    torso.update(b.name for b in arm.data.bones if 'spine' in b.name.lower())
    def faces(keys):
        return [p.vertices[:] for p in body.data.polygons if all(labels[i] in keys for i in p.vertices)]
    palm,chest=faces(hands),faces(torso)
    if not plan or not palm or (not chest and not clothes):
        return {'status':'unmeasured','handFaces':len(palm),'torsoFaces':len(chest)}
    result={'status':'sampled','handFaces':len(palm),'torsoFaces':len(chest),'actions':{}}
    for name,frames in plan.items():
        arm.animation_data.action=bpy.data.actions[name]
        hits={}
        for frame in frames:
            bpy.context.scene.frame_set(frame)
            graph=bpy.context.evaluated_depsgraph_get()
            def points(obj):
                ev=obj.evaluated_get(graph)
                return [ev.matrix_world@v.co for v in ev.data.vertices]
            verts=points(body)
            hand=BVHTree.FromPolygons(verts,palm)
            def test(key,coords,polys):
                pairs=hand.overlap(BVHTree.FromPolygons(coords,polys))
                if pairs:
                    hits.setdefault(key,[]).append([frame,len(pairs)])
            if chest:
                test('torso',verts,chest)
            for obj in clothes:
                test(obj.name,points(obj),[p.vertices[:] for p in obj.data.polygons])
        result['actions'][name]={'samples':frames,'hits':hits}
    return result


def options(args):
    data=json.loads(args.mapping.read_text(encoding='utf-8-sig')) if args.mapping else {}
    if not isinstance(data,dict) or set(data)-{'bones','body','clothes','run'}:
        raise ValueError('Expected bones, body, clothes or run')
    if not isinstance(data.get('bones',{}),dict) or not isinstance(data.get('clothes',[]),list):
        raise ValueError('Invalid role map or clothing list')
    return data


def process(args,dest,write):
    src=args.source.resolve()
    if not src.is_file() or src.suffix.lower() not in ('.glb','.fbx'):
        raise ValueError('Select a rigged GLB or FBX')
    cfg=options(args)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.render.fps=30
    before=None
    if src.suffix.lower()=='.glb':
        before=metadata(src)
        bpy.ops.import_scene.gltf(filepath=str(src))
    else:
        bpy.ops.import_scene.fbx(filepath=str(src),use_anim=True)
    arms=[m for m in scene.objects if m.type=='ARMATURE']
    if len(arms)!=1:
        raise ValueError(f'Expected one armature, found {len(arms)}')
    arm=arms[0]
    widgets={bone.custom_shape for bone in arm.pose.bones if bone.custom_shape}
    meshes=[m for m in scene.objects if m.type=='MESH' and m not in widgets]
    skins=[m for m in meshes if m.find_armature()==arm and m.vertex_groups and len(m.data.vertices)]
    roles,missing,ambiguous=skeleton.resolve(arm.data.bones.keys(),cfg.get('bones'))
    inventory=dict(bones=list(arm.data.bones.keys()),meshes=[m.name for m in meshes],
                   skinned=[m.name for m in skins],roles=roles,missing=missing,ambiguous=ambiguous,
                   clips=[a.name for a in bpy.data.actions])
    write(dest/'inventory.json',inventory)
    if missing or not skins:
        raise ValueError('Cannot identify humanoid. See inventory.json. Missing '+str(missing))
    for side in skeleton.SIDES:
        for a,b in [('Arm','ForeArm'),('ForeArm','Hand'),('UpLeg','Leg')]:
            if arm.data.bones[roles[side+a]] not in arm.data.bones[roles[side+b]].parent_recursive:
                raise ValueError('Unexpected limb hierarchy '+side+a)
    def named(name):
        return next((obj for obj in skins if obj.name==name),None)
    def rank(obj):
        groups=set(dominant(obj))
        return len(groups.intersection(roles.values())),len(obj.data.vertices)
    body=named(cfg['body']) if 'body' in cfg else max(skins,key=rank)
    if body is None:
        raise ValueError('Unknown body mesh')
    clothes=[named(name) for name in cfg.get('clothes',[])]
    if None in clothes or body in clothes or len(set(clothes))!=len(clothes):
        raise ValueError('Specify distinct skinned clothes in inventory.json')
    if 'clothes' not in cfg:
        clothes=[m for m in skins if m!=body and re.search(r'(?i)(shirt|sweater|jacket|blouse|hoodie|trousers|pants|상의|하의)',m.name)]
    arm.data.pose_position='REST'
    bpy.context.view_layer.update()
    frame=measure(arm,body,roles)
    strength={'original':0.,'light':.5,'full':1.}[args.mode]
    shape=dict(height=frame[-1],torsoSpan=frame[-2],scale=args.width if strength else 1)
    shape['changed']=fit_body(body,frame,shape['scale'])
    for obj in clothes:
        fit_body(obj,frame,shape['scale'])
    clothing={obj.name:conform(body,obj,frame[-1],strength) for obj in clothes}
    arm.data.pose_position='POSE'
    arm.animation_data_create()
    prior=arm.animation_data.action
    plan=sample_plan(arm,body)
    warnings=[]
    run=None
    if args.arm_mm:
        choices=[n for n in plan if re.search(r'run|sprint|달리',n,re.I)]
        run=args.review_clip if args.paired else cfg.get('run',choices[0] if len(choices)==1 else None)
        if args.paired and not run:
            run=cfg.get('run')
        if run not in plan:
            raise ValueError('Pick one run clip in mapping JSON')
        scale=arm.matrix_world.to_scale()
        if min(scale)<=0 or max(scale)/min(scale)>1.001:
            raise ValueError('Arm offset requires uniform armature scale')
        for side in skeleton.SIDES:
            chain=[arm.pose.bones[roles[side+k]] for k in ('Arm','ForeArm','Hand')]
            if any(b.rotation_mode!='QUATERNION' for b in chain) or chain[2].parent!=chain[1] or chain[1].parent!=chain[0]:
                raise ValueError('Arm offset requires a direct quaternion chain')
        action=bpy.data.actions[run]
        if action.frame_range[1]-action.frame_range[0]>1200:
            raise ValueError('Select a shorter run action')
        motion.fit_run(arm,action,args.arm_mm/scale.x,roles,frame[4]/scale.x/1.75,
                       paired=args.paired)
    if not clothes:
        warnings.append('No separate garment selected')
    if not plan:
        warnings.append('No motion samples. Weight smoothing disabled.')
    if not strength or not plan or body.data.users>1 or len(body.data.vertices)>250000:
        skin={'status':'unchanged'}
    elif any(not any(g.weight>0 and body.vertex_groups[g.group].name in arm.data.bones
                     for g in v.groups) for v in body.data.vertices):
        skin={'status':'unchanged','reason':'unbound vertices'}
        warnings.append('Unbound vertices. Inspect weights manually.')
    elif any(len([g for g in v.groups if g.weight>0])>4 for v in body.data.vertices):
        skin={'status':'unchanged','reason':'more than four influences'}
        warnings.append('Weight smoothing skipped to retain influences')
    else:
        joints={roles[key] for key in tailor.JOINTS}
        skin=tailor.guarded_weights(body,arm,.24*strength,plan,joints)
    check=contacts(arm,body,clothes,roles,plan)
    write(dest/'intersections.json',check)
    hits={key:len({f for pairs in row['hits'].values() for f,n in pairs})
          for key,row in check.get('actions',{}).items()}
    if any(hits.values()) or check['status']!='sampled':
        warnings.append('Check contact report')
    arm.animation_data.action=prior
    for act in bpy.data.actions:
        act.use_fake_user=True
    scene.frame_set(scene.frame_start)
    bpy.context.view_layer.update()
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(dest/'character.blend'),compress=True)
    path=dest/'character.glb'
    bpy.ops.export_scene.gltf(filepath=str(path),export_format='GLB',export_animation_mode='ACTIONS',
        export_animations=True,export_force_sampling=True,export_all_influences=True,
        export_rest_position_armature=True,export_def_bones=False,export_apply=False,export_yup=True)
    after=metadata(path)
    if after['meshes']<(before['meshes'] if before else len(meshes)) or after['skinned']<len(skins) or after['joints']<len(arm.data.bones):
        raise ValueError('Export lost meshes or joints: '+str(after))
    if before:
        if any(before[k]>after[k] for k in ('meshes','skinned','morphs','joints')):
            raise ValueError('Export lost source data: '+str((before,after)))
        if len(before['clips'])>len(after['clips']) or set(filter(None,before['clips']))-set(after['clips']):
            raise ValueError('Animation mismatch: '+str((before['clips'],after['clips'])))
    elif len(after['clips'])<len(plan):
        raise ValueError('Lost FBX animations')
    if not after['clips']:
        warnings.append('Static model. No animation playback to verify.')
    return dict(profile='humanoid',body=body.name,roles=roles,clothes=clothing,shape=shape,skin=skin,
                adjustedClip=run,armOffsetMm=args.arm_mm,paired=args.paired,
                sourceData=before,output=after,warnings=warnings,contactFrames=hits,contactStatus=check['status'])
