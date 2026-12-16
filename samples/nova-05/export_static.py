"""Export a static preview from an isolated, already-built Nova scene in Blender."""
import bpy
import bmesh
import json
import struct
import sys
from pathlib import Path

if not bpy.app.background or "--" not in sys.argv:
    raise RuntimeError("Run in a background Blender process with -- OUTPUT.glb")
path = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
if path.exists():
    raise FileExistsError(path)
rig, = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"]
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
assert len(meshes) == 9 and all(o.name.startswith("Nova_") for o in meshes)
rig.animation_data.action = bpy.data.actions["Idle__Idle"]
bpy.context.scene.frame_set(32)
bpy.context.view_layer.update()
bpy.ops.object.select_all(action="DESELECT")
for obj in meshes:
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier="Body70")
    world = obj.matrix_world.copy()
    obj.parent = None
    obj.matrix_world = world
    obj.vertex_groups.clear()
    obj.animation_data_clear()
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4], ngon_method="EAR_CLIP")
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    for mat in obj.data.materials:
        tree = mat.node_tree
        bs = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
        port = bs.inputs["Base Color"]
        if not port.links:
            continue
        node = port.links[0].from_node
        if node.type == "MIX_RGB":
            color = node.inputs[1]
            tree.links.remove(port.links[0])
            if color.links:
                tree.links.new(color.links[0].from_socket, port)
            else:
                port.default_value = color.default_value
bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", use_selection=True,
    export_skins=False, export_animations=False, export_vertex_color="ACTIVE",
    export_tangents=True, export_extras=False, export_cameras=False, export_lights=False)
data = path.read_bytes()
doc = json.loads(data[20:20+struct.unpack_from("<I",data,12)[0]])
assert len(doc["meshes"]) == len(doc["nodes"]) == 9
assert not doc.get("skins") and not doc.get("animations")
assert all("bufferView" in image for image in doc["images"])
assert all("JOINTS_0" not in p["attributes"] and "TANGENT" in p["attributes"] and "COLOR_0" in p["attributes"]
           for mesh in doc["meshes"] for p in mesh["primitives"])
assert sum("normalTexture" in m for m in doc["materials"]) == 17
print("NOVA STATIC OK", len(data), "bytes", len(doc["images"]), "packed images")
