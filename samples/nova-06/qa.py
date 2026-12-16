from pathlib import Path
import bpy
import numpy as np
import json
import hashlib
import struct
from mathutils.bvhtree import BVHTree

w = Path(__file__).resolve().parent
sc = bpy.context.scene
rig = next(o for o in sc.objects if o.type == "ARMATURE")


def flags(file):
    buf = file.read_bytes()
    n = struct.unpack_from("<I", buf, 12)[0]
    d = json.loads(buf[20 : 20 + n])
    bin = memoryview(buf)[28 + n :]

    def get(ai):
        ac = d["accessors"][ai]
        v = d["bufferViews"][ac["bufferView"]]
        start = v.get("byteOffset", 0) + ac.get("byteOffset", 0)
        return bin[start : start + v["byteLength"]]

    def keys(anim):
        out = {}
        for ch in anim["channels"]:
            name = d["nodes"][ch["target"]["node"]]["name"]
            samp = anim["samplers"][ch["sampler"]]
            out[(name, ch["target"]["path"])] = [
                hashlib.sha256(get(samp[k])).hexdigest() for k in ("input", "output")
            ]
        return out

    return {a["name"]: keys(a) for a in d["animations"]}


import sys

a = flags(Path(sys.argv[sys.argv.index("--") + 1]))
b = flags(w / "final/character.glb")
print("TRACKS", sum(map(len, b.values())), a == b, flush=True)
assert a == b


def handdata(ob):
    ob.data.calc_loop_triangles()
    return [tuple(t.vertices) for t in ob.data.loop_triangles]


hands = [bpy.data.objects["Nova_Glove_" + k] for k in ("L", "R")]
body = bpy.data.objects["Nova06"]
faces = np.array(handdata(body))
handfaces = list(map(handdata, hands))
V = np.zeros(len(body.data.vertices) * 3, dtype="f")
assert all(
    abs(sum(g.weight for g in v.groups) - 1) < 0.0001 for v in body.data.vertices
)
# Test non-adjacent faces. The cuff surrounds the wrist by design; record it separately.
regions = np.load(w / "bind.npz")["v"]
cuff = (np.abs(regions[:, 0]) > 448) & (regions[:, 2] > 852) & (regions[:, 2] < 1150)
skip = cuff[faces].all(axis=1)
out = {}
for ac in bpy.data.actions:
    rig.animation_data.action = ac
    rows = []
    for frame in range(0, 2 * round(ac.frame_range[1]) + 1):
        sc.frame_set(frame // 2, subframe=frame % 2 * 0.5)
        dg = bpy.context.evaluated_depsgraph_get()
        body.evaluated_get(dg).data.vertices.foreach_get("co", V)
        pts = V.reshape(-1, 3)
        bv = []
        hits = [0, 0]
        finger = 0
        for i, ob in enumerate(hands):
            hv = [v.co.copy() for v in ob.evaluated_get(dg).data.vertices]
            hf = handfaces[i]
            tree = BVHTree.FromPolygons(hv, hf, all_triangles=True)
            bv.append(tree)
            finger += sum(
                1
                for p, q in tree.overlap(tree)
                if p < q and set(hf[p]).isdisjoint(hf[q])
            )
            # Conservative test for each triangle crossing the hand AABB.
            h = np.array(hv)
            lo = h.min(0)
            hi = h.max(0)
            cand = ~skip
            for ax in range(3):
                sub = pts[:, ax][faces]
                cand &= ~(np.all(sub < lo[ax], axis=1) | np.all(sub > hi[ax], axis=1))
            if cand.any():
                used, indices = np.unique(faces[cand].ravel(), return_inverse=True)
                other = BVHTree.FromPolygons(
                    pts[used].tolist(),
                    indices.reshape(-1, 3).tolist(),
                    all_triangles=True,
                )
                hits[i] = len(tree.overlap(other))
        rows.append(
            dict(
                frame=frame / 2,
                self=finger,
                between=len(bv[0].overlap(bv[1])),
                other=hits,
            )
        )
    out[ac.name] = rows
    print(
        ac.name,
        len(rows),
        "finger",
        sum(r["self"] > 0 for r in rows),
        "between",
        sum(r["between"] > 0 for r in rows),
        "body",
        sum(any(r["other"]) for r in rows),
        flush=True,
    )
(w / "final/check.json").write_text(json.dumps(out))


if not out or any(
    r["self"] or r["between"] or any(r["other"]) for rows in out.values() for r in rows
):
    raise RuntimeError("Review hand intersections or missing samples")
