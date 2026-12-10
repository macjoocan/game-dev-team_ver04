"""Smooth two existing joint influences into a separate GLB review candidate."""
import argparse
import json
import os
from pathlib import Path
import struct
import sys
import tempfile

import bpy
import numpy as np


def accessor(doc, data, index, shape, component_types):
    acc = doc["accessors"][index]
    view = doc["bufferViews"][acc["bufferView"]]
    if (acc["type"] != shape or acc["componentType"] not in component_types
            or view["buffer"] != 0 or "sparse" in acc or acc.get("normalized")
            or view.get("extensions")):
        raise ValueError(f"Unsupported accessor layout at index {index}")
    dtype = np.dtype({5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}[acc["componentType"]])
    width = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[shape]
    start = view.get("byteOffset", 0)
    offset = acc.get("byteOffset", 0)
    stride = view.get("byteStride", width * dtype.itemsize)
    count = acc["count"]
    if (count <= 0 or min(start, offset) < 0 or stride < width * dtype.itemsize
            or start + view["byteLength"] > len(data)
            or offset + (count-1)*stride + width*dtype.itemsize > view["byteLength"]):
        raise ValueError(f"Accessor {index} exceeds its buffer view")
    return np.ndarray((count, width), dtype, data, start+offset, (stride, dtype.itemsize))


def smooth(mesh_positions, triangles, joints, weights, names, selected, strength):
    mesh = bpy.data.meshes.new("Joint transition")
    mesh.from_pydata(mesh_positions.tolist(), [], triangles.tolist())
    mesh.update()
    obj = bpy.data.objects.new("Joint transition", mesh)
    bpy.context.scene.collection.objects.link(obj)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    groups = [obj.vertex_groups.new(name=name) for name in names]
    for i, vertex in enumerate(mesh.vertices):
        vertex.select = bool(selected[i])
        for joint, weight in zip(joints[i], weights[i]):
            if weight > 0:
                groups[int(joint)].add([i], float(weight), "REPLACE")
    result = bpy.ops.smoothweights.flood(useSelection=True, affectSelected=True,
                                         strength=strength, oversampling=1, volume=False,
                                         useSymmetry=False, normalize=True, vertexGroups="ALL")
    if result != {"FINISHED"}:
        raise RuntimeError(f"Smooth Weights returned {result}")
    return obj


def skinned_meshes(doc):
    instances = [node for node in doc["nodes"] if "mesh" in node]
    skinned = {node["mesh"] for node in instances if node.get("skin") == 0}
    if not skinned or any(node["mesh"] in skinned and node.get("skin") != 0 for node in instances):
        raise ValueError("Expected meshes used only by the selected skin")
    return [doc["meshes"][i] for i in sorted(skinned)]


def vertex_streams(doc, data, meshes):
    # Material primitives may share the entire vertex stream or have independent streams.
    streams = {}
    for prim in (p for mesh in meshes for p in mesh["primitives"]):
        attrs = prim["attributes"]
        if (prim.get("mode", 4) != 4 or "indices" not in prim or "JOINTS_1" in attrs
                or "WEIGHTS_1" in attrs or prim.get("extensions")):
            raise ValueError("Expected indexed triangles with at most four influences")
        layout = (attrs["POSITION"], attrs["JOINTS_0"], attrs["WEIGHTS_0"])
        if any(key[2] == layout[2] and key != layout for key in streams):
            raise ValueError("A shared weight accessor has conflicting positions or joints")
        faces = accessor(doc, data, prim["indices"], "SCALAR", (5121, 5123, 5125)).reshape(-1, 3)
        streams.setdefault(layout, []).append(faces)
    for (p, j, w), face_sets in streams.items():
        yield (accessor(doc, data, p, "VEC3", (5126,)),
               accessor(doc, data, j, "VEC4", (5121, 5123)),
               accessor(doc, data, w, "VEC4", (5126,)), np.concatenate(face_sets))


def smooth_stream(pos, joints, weights, faces, names, joint_a, joint_b, args):
    if (len(pos) != len(joints) or len(joints) != len(weights) or not np.isfinite(pos).all()
            or np.max(joints) >= len(names) or np.max(faces) >= len(pos)
            or not np.isfinite(weights).all() or np.any(weights < 0)):
        raise ValueError("Invalid skin weights or mesh indices")
    active = weights > 0
    slots_a = (joints == joint_a) & active
    slots_b = (joints == joint_b) & active
    a, b = (np.sum(weights * slots, axis=1) for slots in (slots_a, slots_b))
    selected = (a > args.min_each) & (b > args.min_each) & (a+b > args.min_total)
    if np.any(slots_a[selected].sum(1) != 1) or np.any(slots_b[selected].sum(1) != 1):
        raise ValueError("Duplicate influences in the selected transition")
    rows = np.flatnonzero(selected)
    value_b = b.copy()
    if len(rows):
        obj = smooth(pos, faces, joints, weights, names, selected, args.strength)
        for i in rows:
            values = {g.group: g.weight for g in obj.data.vertices[int(i)].groups}
            total = values.get(joint_a, 0) + values.get(joint_b, 0)
            if total <= 0:
                raise ValueError("The smoothed pair has zero influence")
            value_b[i] = (a[i] + b[i]) * values.get(joint_b, 0) / total
    return rows, slots_a, slots_b, a + b, value_b


def bake(args):
    if args.source.resolve() == args.output.resolve() or (args.output.exists() and args.source.samefile(args.output)):
        raise ValueError("Choose a separate candidate output")
    if (not 0 < args.strength <= 1 or not 0 <= args.min_each < .5
            or not 0 <= args.min_total < 1 or args.bones[0] == args.bones[1]):
        raise ValueError("Invalid strength, thresholds or bone pair")
    raw = bytearray(args.source.read_bytes())
    magic, version, size, json_size, chunk = struct.unpack_from("<4s4I", raw)
    if (magic, version, size, chunk) != (b"glTF", 2, len(raw), 0x4E4F534A):
        raise ValueError("Expected GLB 2 with a JSON header")
    doc = json.loads(raw[20:20+json_size])
    bin_size, bin_type = struct.unpack_from("<II", raw, 20+json_size)
    data = memoryview(raw)[28+json_size:]
    if (bin_type != 0x004E4942 or len(data) != bin_size or len(doc["buffers"]) != 1
            or len(doc["skins"]) != 1):
        raise ValueError("Expected one skin in an embedded GLB")
    names = [doc["nodes"][n].get("name") for n in doc["skins"][0]["joints"]]
    if not all(names) or len(set(names)) != len(names):
        raise ValueError("Expected uniquely named skin joints")
    joint_a, joint_b = (names.index(name) for name in args.bones)
    results, seams = [], {}
    meshes = skinned_meshes(doc)
    streams = list(vertex_streams(doc, data, meshes))
    for index, (pos, joints, weights, faces) in enumerate(streams):
        if any(np.shares_memory(weights, stream[2]) for stream in streams[:index]):
            raise ValueError("Overlapping independent weight accessors")
        result = smooth_stream(pos, joints, weights, faces, names, joint_a, joint_b, args)
        results.append((weights, *result))
        for row in result[0]:
            influence = tuple(sorted((int(j), float(w)) for j, w in zip(joints[row], weights[row]) if w > 0))
            seams.setdefault((tuple(pos[row]), influence), []).append((index, row))
    seam_count = material_seams = 0
    for copies in seams.values():
        if len(copies) > 1:
            value = np.mean([results[index][-1][row] for index, row in copies])
            for index, row in copies:
                results[index][-1][row] = value
            seam_count += 1
            if len({index for index, row in copies}) > 1:
                material_seams += 1

    changed = selected = vertices = 0
    max_delta = 0.0
    for weights, rows, slots_a, slots_b, budget, value_b in results:
        vertices += len(weights)
        selected += len(rows)
        before = weights[rows].copy()
        after = before.copy()
        mask_a, mask_b = slots_a[rows], slots_b[rows]
        after[mask_a] = (budget - value_b)[rows]
        after[mask_b] = value_b[rows]
        if (not np.isfinite(after).all() or np.any(after < 0)
                or not np.allclose(before.sum(1), after.sum(1), atol=2e-7, rtol=0)):
            raise RuntimeError("Weight preservation check failed")
        delta = np.max(np.abs(after - before), axis=1)
        changed += int((delta > 1e-6).sum())
        max_delta = max(max_delta, float(delta.max(initial=0)))
        weights[rows] = after
    if not selected:
        raise ValueError("No vertices match the requested transition")
    if not changed:
        raise ValueError("Smoothing produced no measurable change")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    staging = tempfile.NamedTemporaryFile(dir=args.output.parent, delete=False)
    try:
        with staging:
            staging.write(raw)
        os.replace(staging.name, args.output)
    finally:
        Path(staging.name).unlink(missing_ok=True)
    print(json.dumps({"bones": args.bones, "strength": args.strength, "vertices": vertices,
                      "skinned_meshes": len(meshes), "primitives": sum(len(mesh["primitives"]) for mesh in meshes),
                      "vertex_streams": len(streams),
                      "matched_seams": seam_count, "matched_material_seams": material_seams,
                      "selected": selected, "changed": changed,
                      "max_delta": max_delta, "output": str(args.output)}, ensure_ascii=False))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--bones", nargs=2, required=True, metavar=("JOINT_A", "JOINT_B"))
    parser.add_argument("--strength", type=float, default=.25)
    parser.add_argument("--min-each", type=float, default=.05)
    parser.add_argument("--min-total", type=float, default=.8)
    bake(parser.parse_args(sys.argv[sys.argv.index("--")+1:]))
