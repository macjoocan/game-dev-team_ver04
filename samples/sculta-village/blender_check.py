import bpy, math, json
from pathlib import Path
from mathutils import Vector
assert bpy.app.background
d=Path(__file__).resolve().parent
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(d/'harbor.glb'))
scene=bpy.context.scene
meshes=[o for o in scene.objects if o.type=='MESH']
triangles=0
for ob in meshes:
    ob.data.calc_loop_triangles()
    triangles+=len(ob.data.loop_triangles)
    assert all(math.isfinite(f) for v in ob.data.vertices for f in v.co)
spec=json.loads((d/'manifest.json').read_text(encoding='utf-8'))
assert triangles==spec['triangles'] and len(meshes)==spec['meshCount']
print('Re-import OK',len(meshes),'meshes',triangles,'triangles')
scene.world=bpy.data.worlds.new('Harbor dusk')
scene.world.color=(.12,.19,.38)
def place(data,xyz,target=None):
    ob=bpy.data.objects.new(data.name,data)
    scene.collection.objects.link(ob)
    ob.location=xyz
    if target: ob.rotation_euler=(Vector(target)-ob.location).to_track_quat('-Z','Y').to_euler()
    return ob
cam=bpy.data.cameras.new('Harbor view')
cam.type='ORTHO'
cam.ortho_scale=36
scene.camera=place(cam,(15,-39,30),(0,0,1.83))
scene.render.resolution_x=1600
scene.render.resolution_y=1000
for xyz,power,rgb in [((-11,11,21),2.3,(.46,.67,1)),((7,-12,7),1,(1,.66,.45))]:
    data=bpy.data.lights.new('Harbor twilight','SUN')
    data.energy=power
    data.angle=.15
    data.color=rgb
    place(data,xyz,(0,0,0))
for a in spec['instances']:
    if a['name'] not in ('lamp','crystal'):continue
    x,y,z=a['position']
    obj=bpy.data.lights.new('Pier light','POINT')
    cold=a['name']=='crystal'
    obj.energy=260 if cold else 64
    obj.color=(.03,.8,1) if cold else (1,.41,.09)
    obj.shadow_soft_size=.8
    place(obj,(x,-z,y+1.54))
bpy.ops.object.select_all(action='DESELECT')
scene.view_settings.view_transform='Standard'
bpy.ops.wm.save_as_mainfile(filepath=str(d/'harbor.blend'),compress=True)
