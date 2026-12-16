import bpy
import json
import struct
import numpy as np
from pathlib import Path
from mathutils import Vector, Matrix

w = Path(__file__).resolve().parent
scene = bpy.context.scene
if (
    not bpy.app.background
    or (w / "final/character.blend").exists()
    or (w / "final/character.glb").exists()
):
    raise RuntimeError("Use an isolated working copy and an empty final directory")
(w / "final").mkdir(exist_ok=True)
rig = next(ob for ob in scene.objects if ob.type == "ARMATURE")
assert bpy.app.background and len(rig.data.bones) == 70
for ob in list(scene.objects):
    if ob != rig and not ob.name.startswith("Nova_Glove"):
        bpy.data.objects.remove(ob, do_unlink=True)
rig.animation_data.action = bpy.data.actions["Idle__Idle"]
scene.frame_set(32)
bpy.data.orphans_purge(do_recursive=True)
data = np.load(w / "bind.npz")
verts = data["v"]
faces = data["f"]
coords = data["uv"]
weights = data["weights"]
keys = data["labels"].tolist()
inv = rig.matrix_world.inverted()
me = bpy.data.meshes.new("Nova06")
me.from_pydata([inv @ Vector(p * 0.001) for p in verts], [], faces.tolist())
assert not me.validate(verbose=True)
me.update()
obj = bpy.data.objects.new("Nova06", me)
scene.collection.objects.link(obj)
obj.parent = rig
obj.matrix_parent_inverse = Matrix.Identity(4)
uv = me.uv_layers.new(name="Multiview")
uv.data.foreach_set("uv", np.ascontiguousarray(coords.reshape(-1), dtype="f"))
me.polygons.foreach_set("use_smooth", np.ones(len(faces), bool))
for col, key in enumerate(keys):
    assert key in rig.data.bones
    mask = weights[:, col] > 1e-6
    if not mask.any():
        continue
    group = obj.vertex_groups.new(name=key)
    for i in np.flatnonzero(mask):
        group.add([int(i)], float(weights[i, col]), "REPLACE")
obj.modifiers.new("Body70", "ARMATURE").object = rig
mat = bpy.data.materials.new("Nova06_Illustration")
mat.use_nodes = True
ns = mat.node_tree.nodes
ls = mat.node_tree.links
bs = next(n for n in ns if n.type == "BSDF_PRINCIPLED")
im = bpy.data.images.load(str(w / "nova.png"))
im.pack()
tex = ns.new("ShaderNodeTexImage")
tex.image = im
tex.location = (-600, 220)
ls.new(tex.outputs["Color"], bs.inputs["Base Color"])
bs.inputs["Roughness"].default_value = 0.64
bs.inputs["Specular IOR Level"].default_value = 0.17
me.materials.append(mat)
bpy.context.view_layer.update()
bpy.context.preferences.filepaths.save_version = 0
dst = w / "final"
bpy.ops.wm.save_as_mainfile(filepath=str(dst / "character.blend"), compress=True)
bpy.ops.export_scene.gltf(
    filepath=str(dst / "character.glb"),
    export_format="GLB",
    export_animation_mode="ACTIONS",
    export_animations=True,
    export_force_sampling=True,
    export_all_influences=True,
    export_rest_position_armature=True,
    export_def_bones=False,
    export_apply=False,
    export_yup=True,
    export_tangents=True,
    export_texcoords=True,
    export_normals=True,
    export_vertex_color="ACTIVE",
)
buf = (dst / "character.glb").read_bytes()
j = json.loads(buf[20 : 20 + struct.unpack_from("<I", buf, 12)[0]])
print(
    "Nova06",
    len(verts),
    len(faces),
    "glb",
    len(buf),
    "meshes",
    len(j["meshes"]),
    "animations",
    len(j["animations"]),
    "images",
    len(j["images"]),
    flush=True,
)
