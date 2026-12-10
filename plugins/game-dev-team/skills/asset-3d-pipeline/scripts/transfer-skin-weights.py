"""Compare nearest-surface and robust weight transfer on an aligned body and garment.

blender -b rig.blend --python-exit-code 1 -P transfer-skin-weights.py -- \
  --source Body --target Coat --out coat.blend --mode robust --distance .02 \
  --python path/to/python --reference path/to/RobustSkinWeightsTransferCode

The tested external Python 3.12 environment uses numpy==1.26.4, scipy==1.12.0,
and libigl==2.5.1. The reference checkout
is rin-23/RobustSkinWeightsTransferCode, commit a60263c17f38625b98a62bea09c91f61f7b865f0
(MIT). No third-party code is included. Inputs must share a bind pose in world space.
"""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

import numpy as np


def mesh_check(vertices, triangles, label):
    if (vertices.ndim != 2 or vertices.shape[1] != 3 or not np.isfinite(vertices).all()
            or triangles.ndim != 2 or triangles.shape[1] != 3 or not len(triangles)
            or not np.issubdtype(triangles.dtype, np.integer)
            or triangles.min() < 0 or triangles.max() >= len(vertices)
            or len(np.unique(triangles)) != len(vertices)):
        raise ValueError(f"{label}: expected a finite triangle mesh with no loose vertices")
    p, q, r = vertices[triangles].transpose(1, 0, 2)
    areas = np.linalg.norm(np.cross(q - p, r - p), axis=1)
    if np.any(areas <= 0):
        raise ValueError(f"{label}: remove degenerate triangles before solving")


def transfer(source, source_faces, source_weights, target, target_faces, *, reference,
             mode, distance, angle, influences):
    import igl
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components

    mesh_check(source, source_faces, "source")
    mesh_check(target, target_faces, "target")
    if (source_weights.ndim != 2 or source_weights.shape[0] != len(source)
            or not source_weights.shape[1] or not np.isfinite(source_weights).all()
            or source_weights.min() < 0 or not np.allclose(source_weights.sum(1), 1, atol=1e-4)):
        raise ValueError("The source needs normalized deform-bone weights on every vertex")
    if (mode not in ("nearest", "robust") or not np.isfinite(distance) or distance <= 0
            or not 0 <= angle <= 180 or influences < 1):
        raise ValueError("Invalid transfer mode, distance, angle or influence count")
    filename = Path(reference) / "src" / "utils.py"
    spec = importlib.util.spec_from_file_location("rin23_transfer_reference", filename)
    ref = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(ref)

    dist2, face_ids, _, bary = ref.find_closest_point_on_surface(target, source, source_faces)
    nearest = ref.interpolate_attribute_from_bary(source_weights, bary, face_ids, source_faces)
    source_normals = igl.per_vertex_normals(source, source_faces)
    target_normals = igl.per_vertex_normals(target, target_faces)
    normal = ref.interpolate_attribute_from_bary(source_normals, bary, face_ids, source_faces)
    denominator = np.linalg.norm(normal, axis=1) * np.linalg.norm(target_normals, axis=1)
    cosine = np.divide(np.sum(normal * target_normals, axis=1), denominator,
                       out=np.full(len(target), -1.), where=denominator > 0)
    trusted = ((dist2 <= distance ** 2) & (denominator > 0)
               & (np.clip(cosine, -1., 1.) >= np.cos(np.deg2rad(angle)) - 1e-12))
    edges = np.concatenate([target_faces[:, [0, 1]], target_faces[:, [1, 2]]])
    graph = coo_matrix((np.ones(len(edges)), (edges[:, 0], edges[:, 1])),
                       shape=(len(target), len(target))).tocsr()
    n_components, labels = connected_components(graph, directed=False)
    anchor_counts = np.bincount(labels[trusted], minlength=n_components)
    result = nearest.copy()
    if mode == "robust" and not trusted.all():
        empty = np.flatnonzero(anchor_counts == 0)
        if len(empty):
            raise ValueError(f"No trusted match on target component(s) {empty.tolist()}; "
                             "check bind-pose alignment or transfer those parts separately")
        result, success = ref.inpaint(target, target_faces, nearest, trusted)
        if not success or not np.isfinite(result).all():
            raise ValueError("The reference weight-inpainting solver failed")
        result[trusted] = nearest[trusted]

    if not np.isfinite(result).all():
        raise ValueError("Non-finite transfer weights")
    raw_minimum = float(result.min())
    result = np.maximum(result, 0)
    pruned = np.count_nonzero(result > 1e-12, axis=1) > influences
    if result.shape[1] > influences:
        # Stable ordering keeps equal influences deterministic across machines.
        omit = np.argsort(-result, axis=1, kind="stable")[:, influences:]
        np.put_along_axis(result, omit, 0., axis=1)
    sums = result.sum(axis=1, keepdims=True)
    if np.any(sums <= 0):
        raise ValueError("Transfer produced an unweighted target vertex")
    result /= sums
    report = dict(mode=mode, reference_file_sha256=hashlib.sha256(filename.read_bytes()).hexdigest(),
                  target_vertices=len(target), trusted_vertices=int(trusted.sum()),
                  inpainted_vertices=int((~trusted).sum()) if mode == "robust" else 0,
                  anchors_per_component=anchor_counts.tolist(), distance_m=distance,
                  normal_angle_deg=angle, max_influences=influences, pruned_rows=int(pruned.sum()),
                  pre_export_min_weight=raw_minimum, max_row_sum_error=float(np.abs(result.sum(1) - 1).max()))
    return result, trusted, report


def read_mesh(obj, metres):
    data = obj.data
    data.calc_loop_triangles()
    xyz = np.asarray([v.co[:] for v in data.vertices], dtype=np.float64)
    world = np.asarray(obj.matrix_world)
    return ((xyz @ world[:3, :3].T + world[:3, 3]) * metres,
            np.asarray([t.vertices[:] for t in data.loop_triangles], dtype=np.int64))


def blender_transfer(args):
    import bpy

    path = Path(bpy.data.filepath)
    if not bpy.data.filepath or args.out.suffix.lower() != ".blend":
        raise ValueError("Open a saved .blend and use a separate .blend candidate path")
    if args.out.exists() or (args.report and args.report.exists()):
        raise ValueError("Choose new candidate and report paths")
    if args.report and args.report.resolve() == args.out.resolve():
        raise ValueError("Choose separate .blend and report paths")
    source = bpy.data.objects.get(args.source)
    target = bpy.data.objects.get(args.target)
    if (not source or not target or source == target
            or any(obj.type != "MESH" for obj in (source, target))):
        raise ValueError("Select two different mesh objects")
    source_modifiers = [m for m in source.modifiers if m.type == "ARMATURE" and m.show_viewport]
    target_modifiers = [m for m in target.modifiers if m.type == "ARMATURE"]
    arm = source_modifiers[0].object if len(source_modifiers) == 1 else None
    if (not arm or len(target_modifiers) > 1
            or any(m.object != arm or not m.show_viewport for m in target_modifiers)):
        raise ValueError("Use a skinned source and a target in the same bind pose and armature")
    bones = [b.name for b in arm.data.bones if b.use_deform]
    columns = {name: i for i, name in enumerate(bones)}
    groups = {g.index: columns[g.name] for g in source.vertex_groups if g.name in columns}
    weights = np.zeros((len(source.data.vertices), len(bones)), dtype=np.float64)
    for v in source.data.vertices:
        for entry in v.groups:
            if entry.group in groups:
                weights[v.index, groups[entry.group]] = entry.weight
    metres = bpy.context.scene.unit_settings.scale_length
    pose = arm.data.pose_position
    try:
        arm.data.pose_position = "REST"
        bpy.context.view_layer.update()
        source_v, source_f = read_mesh(source, metres)
        target_v, target_f = read_mesh(target, metres)
    finally:
        arm.data.pose_position = pose
        bpy.context.view_layer.update()
    with tempfile.TemporaryDirectory() as temp:
        packed = Path(temp) / "bind.npz"
        solved = Path(temp) / "weights.npz"
        np.savez(packed, source=source_v, source_faces=source_f, source_weights=weights,
                 target=target_v, target_faces=target_f)
        subprocess.run([args.python, str(Path(__file__).resolve()), "--solve",
                        str(packed), str(solved), "--mode", args.mode,
                        "--reference", str(args.reference), "--distance", str(args.distance),
                        "--angle", str(args.angle), "--influences", str(args.influences)], check=True)
        with np.load(solved, allow_pickle=False) as result:
            candidate = result["weights"]
            report = json.loads(str(result["report"]))
    if target.data.users > 1:
        target.data = target.data.copy()
    rows = list(range(len(target.data.vertices)))
    for column, name in enumerate(bones):
        group = target.vertex_groups.get(name)
        if group:
            group.remove(rows)
        members = np.flatnonzero(candidate[:, column] > 0)
        if len(members) and group is None:
            group = target.vertex_groups.new(name=name)
        for i in members:
            group.add([int(i)], float(candidate[i, column]), "REPLACE")
    if not target_modifiers:
        target.modifiers.new(name="Garment skin", type="ARMATURE").object = arm
    args.out.parent.mkdir(parents=True, exist_ok=True)
    operation = bpy.ops.wm.save_as_mainfile(filepath=str(args.out.resolve()), copy=True)
    if operation != {"FINISHED"}:
        raise RuntimeError(f"Blender save failed: {operation}")
    report.update(source_blend=str(path), source_mesh=source.name, target_mesh=target.name,
                  armature=arm.name, bones=bones)
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report))


def main():
    external = "--solve" in sys.argv[1:]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reference", type=Path, required=True)
    parser.add_argument("--mode", choices=["nearest", "robust"], required=True)
    parser.add_argument("--distance", type=float, required=True, help="Trusted-match distance in metres")
    parser.add_argument("--angle", type=float, default=30., help="Trusted normal difference in degrees")
    parser.add_argument("--influences", type=int, default=4)
    if external:
        parser.add_argument("--solve", nargs=2, type=Path, metavar=("INPUT_NPZ", "OUTPUT_NPZ"))
        args = parser.parse_args()
        source, dest = args.solve
        if dest.exists() or dest.suffix.lower() != ".npz":
            raise ValueError("Choose a new .npz candidate")
        with np.load(source, allow_pickle=False) as arrays:
            result, trusted, report = transfer(**dict(arrays), reference=args.reference, mode=args.mode,
                                               distance=args.distance, angle=args.angle, influences=args.influences)
        np.savez(dest, weights=result, trusted=trusted, report=json.dumps(report))
    else:
        parser.add_argument("--source", required=True, help="Source mesh object name")
        parser.add_argument("--target", required=True, help="Target mesh object name")
        parser.add_argument("--out", required=True, type=Path)
        parser.add_argument("--report", type=Path)
        parser.add_argument("--python", required=True, help="External Python executable")
        argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
        blender_transfer(parser.parse_args(argv))


if __name__ == "__main__":
    main()
