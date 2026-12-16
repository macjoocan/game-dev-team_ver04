"""Prepare a separate Baku QA copy. Never save changes to the input."""
import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
import humanoid as h


def split_probe(arm,body,roles,tag):
    # Same weights, transforms, topology and action as the evaluated body.
    names=set()
    if tag=='Torso':
        names.update(roles[k] for k in ('Spine','Chest','Hips') if k in roles)
        names.update(b.name for b in arm.data.bones if 'spine' in b.name.lower())
    else:
        joint=arm.data.bones[roles[tag]]
        names.add(joint.name)
        names.update(b.name for b in joint.children_recursive)
    labels=h.dominant(body)
    faces=[p.vertices[:] for p in body.data.polygons if all(labels[i] in names for i in p.vertices)]
    if not faces:
        return None
    ids=sorted({i for p in faces for i in p})
    remap={old:new for new,old in enumerate(ids)}
    data=bpy.data.meshes.new('QA_'+tag)
    data.from_pydata([body.data.vertices[i].co[:] for i in ids],[],
                     [tuple(remap[i] for i in face) for face in faces])
    data.update()
    probe=bpy.data.objects.new(data.name,data)
    bpy.context.scene.collection.objects.link(probe)
    probe.parent=body.parent
    probe.matrix_parent_inverse=body.matrix_parent_inverse.copy()
    probe.matrix_basis=body.matrix_basis.copy()
    for g in body.vertex_groups:
        probe.vertex_groups.new(name=g.name)
    for old,i in remap.items():
        for g in body.data.vertices[old].groups:
            probe.vertex_groups[g.group].add([i],g.weight,'REPLACE')
    skin=probe.modifiers.new('Skin','ARMATURE')
    skin.object=arm
    skin.use_deform_preserve_volume=next(m.use_deform_preserve_volume for m in body.modifiers if m.type=='ARMATURE')
    return probe.name


def stage(dest,clip,frames,body_name,offset):
    scene=bpy.context.scene
    if body_name:
        arm=scene.objects[body_name].find_armature()
    else:
        arm,=[o for o in scene.objects if o.type=='ARMATURE' and not o.hide_render]
    roles,missing,_=h.skeleton.resolve(arm.data.bones.keys())
    manifest=Path(bpy.data.filepath).parent/'manifest.json'
    if manifest.exists():
        custom=json.loads(manifest.read_text(encoding='utf-8-sig')).get('roles')
        if custom:
            roles,missing,_=h.skeleton.resolve(arm.data.bones.keys(),custom)
    skins=[o for o in scene.objects if o.type=='MESH' and o.find_armature()==arm and o.vertex_groups]
    body=next(o for o in skins if o.name==body_name) if body_name else max(skins,key=lambda o:len(o.data.vertices))
    action=bpy.data.actions[clip]
    arm.animation_data_create()
    arm.animation_data.action=action
    if offset:
        arm.data.pose_position='REST'
        bpy.context.view_layer.update()
        height=h.measure(arm,body,roles)[-1]
        arm.data.pose_position='POSE'
        scale=arm.matrix_world.to_scale().x
        h.motion.fit_run(arm,action,offset/scale,roles,height/scale/1.75)
    arm.data.pose_position='POSE'
    scene.frame_start=min(frames)
    scene.frame_end=max(frames)
    scene.frame_set(frames[0])
    # Authoring clutter and other lights must not affect the controlled renders.
    for o in scene.objects:
        if o.type=='LIGHT' or o.name.startswith('StudySword'):
            o.hide_render=True
    scene.world=bpy.data.worlds.new("QA Studio")
    scene.world.color=(.08,.11,.15)
    scene.render.film_transparent=False
    scene.cycles.use_denoising=True
    scene.view_settings.view_transform='AgX'
    for name,point,power,color in [
            ('Key',(-2,-3,3.4),420,(1,.84,.69)),
            ('Fill',(2,-2,1.65),170,(.68,.85,1)),
            ('Rim',(1,2,2.8),520,(.68,.86,1))]:
        light=bpy.data.lights.new('QA '+name,'AREA')
        light.energy=power
        light.color=color
        light.shape='DISK'
        light.size=2
        obj=bpy.data.objects.new(light.name,light)
        scene.collection.objects.link(obj)
        obj.location=point
        obj.rotation_euler=(Vector((0,0,1))-obj.location).to_track_quat('-Z','Y').to_euler()
    bpy.context.view_layer.update()
    def bounds(frame):
        scene.frame_set(frame)
        graph=bpy.context.evaluated_depsgraph_get()
        ev=body.evaluated_get(graph)
        coords=[ev.matrix_world@v.co for v in ev.data.vertices]
        return [[min(p[i] for p in coords) for i in range(3)],[max(p[i] for p in coords) for i in range(3)]]
    box=bounds(frames[0])
    scene.frame_set(frames[0])
    # Do not approximate morph targets or corrective modifier stacks with an incomplete proxy.
    proxies=[]
    if not missing and not body.data.shape_keys and all(m.type=='ARMATURE' for m in body.modifiers):
        proxies=[x for tag in ('Torso','LeftHand','RightHand') if (x:=split_probe(arm,body,roles,tag))]
    info=dict(body=body.name,meshes=[o.name for o in skins if not o.hide_render],
              proxies=proxies,clip=clip,frames=frames,box=box,offsetMm=offset)
    (dest/'stage.json').write_text(json.dumps(info,indent=2),encoding='utf8')
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(dest/'stage.blend'),compress=True)


if __name__=='__main__':
    if not bpy.app.background:
        raise RuntimeError('Use a background copy')
    args=json.loads(Path(sys.argv[-1]).read_text(encoding='utf8'))
    stage(Path(sys.argv[-1]).parent,args['clip'],args['frames'],args['body'],args['offset'])
