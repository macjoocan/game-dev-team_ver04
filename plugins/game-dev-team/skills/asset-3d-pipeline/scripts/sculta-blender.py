"""Batch only. Load Sculta GLB instances, weld per component, export and render."""
import bpy
import bmesh
import json
import math
import sys
from pathlib import Path
from mathutils import Vector, Matrix

if not bpy.app.background:
    raise RuntimeError("Use a separate Blender --background process")
root = Path(sys.argv[sys.argv.index("--")+1]).resolve()
spec = json.loads((root / 'raw.json').read_text(encoding='utf-8'))
for sub in ['models','renders']:
    (root/sub).mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
materials = {}
models = []
report = []
for item in sorted(spec['models'],key=lambda m:m['id']):
    name = item['id']
    before = set(scene.objects)
    bpy.ops.import_scene.gltf(filepath=str(root/(name+'.glb')))
    added = set(scene.objects)-before
    parts = sorted([ob for ob in added if ob.type=='MESH'],key=lambda ob:ob.name)
    if len(parts)!=item['parts']:
        raise ValueError('import lost parts: '+name)
    vertices,faces,slots,ids = [],[],[],[]
    for obj in parts:
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bm.transform(obj.matrix_world)
        bmesh.ops.remove_doubles(bm,verts=list(bm.verts),dist=0.000001)
        bm.verts.index_update()
        start = len(vertices)
        vertices.extend(v.co.copy() for v in bm.verts)
        for face in bm.faces:
            mat = obj.data.materials[face.material_index]
            label = mat.name.split('.')[0]
            if label not in materials:
                materials[label]=mat
                shader=next((n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED'),None)
                if shader and label in ('AL_amber','AL_fire','AL_cyan','AL_ice','AL_sky'):
                    shader.inputs['Emission Strength'].default_value=1.85 if label!='AL_sky' else .65
            if label not in slots:
                slots.append(label)
            ids.append(slots.index(label))
            faces.append(tuple(start+v.index for v in face.verts))
        bm.free()
    for obj in added:
        bpy.data.objects.remove(obj,do_unlink=True)
    low = min(v.z for v in vertices)
    for v in vertices:
        v.z -= low
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices,[],faces)
    mesh.update()
    for label in slots:
        mesh.materials.append(materials[label])
    for poly,idx in zip(mesh.polygons,ids):
        poly.material_index=idx
    obj = bpy.data.objects.new(name,mesh)
    scene.collection.objects.link(obj)
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active=obj
    bpy.context.view_layer.update()
    # UVs are generated on the welded component shells, before GLB normal splits.
    mesh.uv_layers.new(name='UVMap')
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(55),island_margin=.002,scale_to_bounds=True)
    bpy.ops.object.mode_set(mode='OBJECT')
    mesh.calc_loop_triangles()
    if len(mesh.loop_triangles)!=item['triangles']:
        raise ValueError('triangle count changed: '+name)
    out=root/'models'/(name+'.glb')
    bpy.ops.export_scene.gltf(filepath=str(out),export_format='GLB',use_selection=True,export_yup=True,export_animations=False)
    info=dict(id=name,parts=len(parts),objects=1,triangles=len(mesh.loop_triangles),materials=slots,
              dimensions=list(obj.dimensions),ground=float(low),bytes=out.stat().st_size)
    report.append(info)
    models.append(obj)
    obj.hide_render=True

scene.render.engine='CYCLES'
scene.cycles.samples=16
scene.cycles.max_bounces=1
scene.cycles.use_denoising=True
scene.render.use_persistent_data=True
scene.render.film_transparent=True
scene.render.image_settings.file_format='PNG'
scene.render.image_settings.color_mode='RGBA'
scene.render.image_settings.color_depth='8'
scene.render.resolution_percentage=100
scene.render.resolution_x=scene.render.resolution_y=384
scene.view_settings.view_transform='Standard'
scene.world=bpy.data.worlds.new('Twilight')
scene.world.color=(.37,.45,.61)
def aim(ob,point):
    ob.rotation_euler=(Vector(point)-ob.location).to_track_quat('-Z','Y').to_euler()
for pos,power,col in [((-5,-7,9),3.3,(1,.84,.68)),((2,5,6),2.5,(.41,.76,1)),((7,-2,3),.8,(.77,.84,1))]:
    light=bpy.data.lights.new('Sun','SUN')
    light.energy=power
    light.angle=math.radians(8)
    light.color=col
    ob=bpy.data.objects.new('Sun',light)
    scene.collection.objects.link(ob)
    ob.location=pos
    aim(ob,(0,0,0))
cam=bpy.data.objects.new('Ortho',bpy.data.cameras.new('Ortho'))
scene.collection.objects.link(cam)
scene.camera=cam
cam.data.type='ORTHO'
cam.location=(10,-17.320508,11.547005)
aim(cam,(0,0,0))
basis=cam.rotation_euler.to_matrix()
for index,ob in enumerate(models):
    ob.hide_render=False
    angles=[math.radians(-45*i) for i in range(8)]
    projections=[]
    for angle in angles:
        transform=basis.transposed() @ Matrix.Rotation(angle,3,'Z')
        projections.append([transform @ v.co for v in ob.data.vertices])
    # Use a single orthographic scale per asset across all angles.
    ymin=min(v.y for vs in projections for v in vs)
    ymax=max(v.y for vs in projections for v in vs)
    scale=max((ymax-ymin)/.86,max(abs(v.x) for vs in projections for v in vs)/.43)
    cam.data.ortho_scale=scale
    cam.location=basis @ Vector((0,(ymax+ymin)*.5,32))
    report[index].update(scale=scale,pivot=[.5,.5+(ymax+ymin)*.5/scale])
    for frame,angle in enumerate(angles):
        ob.rotation_euler.z=angle
        scene.render.filepath=str(root/'renders'/f'{ob.name}_{frame:02}.png')
        bpy.ops.render.render(write_still=True)
    ob.rotation_euler.z=0
    ob.hide_render=True

for index,ob in enumerate(models):
    ob.hide_render=False
    ob.location.x=(index-(len(models)-1)/2)*5
cam.location=basis @ Vector((0,1.9,40))
cam.data.ortho_scale=max(8,len(models)*5.5)
scene.render.resolution_x=1440
scene.render.resolution_y=800
scene.render.filepath='//preview.png'
bpy.ops.wm.save_as_mainfile(filepath=str(root/'yard.blend'))
(root/'render.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
