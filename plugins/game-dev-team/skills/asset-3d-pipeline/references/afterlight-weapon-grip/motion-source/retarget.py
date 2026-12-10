"""Bake KayKit's CC0 one-handed strikes onto the silver courier's local rest axes."""
import argparse
import hashlib
import runpy
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import numpy as np
from scipy.spatial.transform import Rotation

HERE = Path(__file__).resolve().parent
IO = runpy.run_path(str(HERE.parents[2] / "scripts" / "bake-motion-transition.py"))
SOURCE_MEMBER = "KayKit_Character_Animations_1.1/Animations/gltf/Rig_Medium/Rig_Medium_CombatMelee.glb"
SOURCE_HASH = "c55e6ec1c79e83ae21d46fe1cd921c1b64be8b9a524a24517e51c6ba99231459"
CLIPS = {"CourierSlashDown": "Melee_1H_Attack_Chop",
         "CourierSlashAcross": "Melee_1H_Attack_Slice_Horizontal"}


class Rig:
    def __init__(self, path):
        self.doc, self.buffer = IO["read_glb"](path)
        self.nodes = self.doc["nodes"]
        self.by_name = {n["name"]: i for i, n in enumerate(self.nodes)}
        self.parent = {child: i for i, n in enumerate(self.nodes) for child in n.get("children", [])}
        self.order = []

        def visit(i):
            self.order.append(i)
            for child in self.nodes[i].get("children", []):
                visit(child)

        for i in range(len(self.nodes)):
            if i not in self.parent:
                visit(i)
        if any("matrix" in n or not np.allclose(n.get("scale", [1, 1, 1]), 1, atol=2e-5) for n in self.nodes):
            raise ValueError("Expected normalized GLB rigs with unit scale")
        self.pos = np.array([n.get("translation", [0., 0., 0.]) for n in self.nodes])
        self.quat = np.array([n.get("rotation", [0., 0., 0., 1.]) for n in self.nodes])
        self.rest_pos, self.rest_rot = self.world_pose(self.pos, self.quat)
        self.clips = {a["name"]: a for a in self.doc.get("animations", [])}

    def read(self, idx):
        return IO["accessor"](self.doc, self.buffer, idx)

    def world_pose(self, pos, quat):
        positions = np.empty_like(pos)
        rotations = [None] * len(self.nodes)
        for i in self.order:
            rot = Rotation.from_quat(quat[i])
            if i not in self.parent:
                positions[i], rotations[i] = pos[i], rot
            else:
                p = self.parent[i]
                positions[i] = positions[p] + rotations[p].apply(pos[i])
                rotations[i] = rotations[p] * rot
        return positions, rotations

    def sample(self, name, subdivisions=1):
        clip = self.clips[name]
        channels = []
        for ch in clip["channels"]:
            sampler = clip["samplers"][ch["sampler"]]
            t = self.read(sampler["input"])[:, 0]
            v = self.read(sampler["output"])
            path = ch["target"]["path"]
            if path == "scale":
                if not np.allclose(v, 1, atol=2e-5):
                    raise ValueError("Animated nonunit scale unsupported")
            else:
                channels.append((ch["target"]["node"], path, t, v, sampler.get("interpolation", "LINEAR")))
        times = np.unique(np.concatenate([t for _, _, t, _, _ in channels]))
        if subdivisions > 1:
            # Solve contacts inside each source frame as well. Interpolating two
            # planted IK keys can sink a sole as the knees straighten on impact.
            steps = np.arange(subdivisions) / subdivisions
            mid = times[:-1, None] + np.diff(times)[:, None] * steps
            times = np.r_[mid.ravel(), times[-1]]
        positions = np.repeat(self.pos[None], len(times), axis=0)
        quats = np.repeat(self.quat[None], len(times), axis=0)
        for i, path, t, v, method in channels:
            output = quats if path == "rotation" else positions
            output[:, i] = IO["sample_track"](t, v, path, method, times)
        return times, [self.world_pose(p, q) for p, q in zip(positions, quats)]


def unit(v):
    return v / np.linalg.norm(v)


def aim(current, new_direction):
    """Minimal world swing between two nonopposing leg directions; preserve bone twist."""
    a, b = unit(current), unit(new_direction)
    cross = np.cross(a, b)
    n = np.linalg.norm(cross)
    if n < 1e-8:
        if np.dot(a, b) < 0:
            raise ValueError("Unresolved opposite IK directions")
        return Rotation.identity()
    return Rotation.from_rotvec(cross * (np.arctan2(n, np.dot(a, b)) / n))


def blend(a, b, weight):
    return a * Rotation.from_rotvec((a.inv() * b).as_rotvec() * weight)


BONES = {
    "Hips": ("hips",), "Spine02": ("spine",), "Spine01": ("spine", "chest", .5),
    "Spine": ("chest",), "neck": ("chest", "head", .4), "Head": ("head",),
}
for side, suffix in (("Left", ".l"), ("Right", ".r")):
    BONES[side + "Shoulder"] = ("chest", "upperarm" + suffix, .12)
    for target, source in (("Arm", "upperarm"), ("ForeArm", "lowerarm"), ("Hand", "hand"),
                           ("UpLeg", "upperleg"), ("Leg", "lowerleg"), ("Foot", "foot"),
                           ("ToeBase", "toes")):
        BONES[side + target] = (source + suffix,)
# The +Y socket is the blade axis in KayKit. Rest-space delta aligns it to the
# actual +Z blade of the courier, retaining the source hand and socket animation.
BONES["RightHand"] = ("handslot.r",)


def envelope(t, keys):
    """Ease between authored pose accents in the original clip's seconds."""
    clock, amounts = zip(*keys)
    i = np.searchsorted(clock, t, side="right")
    if i == 0 or i == len(clock):
        return amounts[0] if i == 0 else amounts[-1]
    u = (t - clock[i - 1]) / (clock[i] - clock[i - 1])
    return amounts[i - 1] + (amounts[i] - amounts[i - 1]) * u * u * (3 - 2*u)


def pose_courier(source_clip, t, rotations, ids):
    """Open the silhouette at the two extremes and aim the chop at the opponent."""
    if source_clip == CLIPS["CourierSlashDown"]:
        wind = envelope(t, [(0, 0), (.43, 1), (.533, 1), (.60, 0)])
        hit = envelope(t, [(0, 0), (.50, 0), (.60, 1), (.75, 1), (1.067, 0)])
        yaw, pitch = -20 * wind + 28 * hit, -30 * wind
        roll = 0
        advance = .13 * hit - .035 * wind
    else:
        wind = envelope(t, [(0, 0), (.19, 1), (.267, 0)])
        follow = envelope(t, [(0, 0), (.267, 0), (.38, 1), (.68, 1), (1.06, 0)])
        yaw, pitch = 32 * wind - 27 * follow, 0
        roll = 10 * wind + 30 * follow
        advance = 0
    # These are world rotations. The chest starts the turn, then the arm follows.
    # Head and off hand retain most of the donor's counterbalance.
    participation = {"Hips": .19, "Spine02": .35, "Spine01": .55, "Spine": .76,
                     "neck": .32, "Head": .15, "RightShoulder": .83, "RightArm": .9,
                     "RightForeArm": .96, "RightHand": 1., "LeftShoulder": .53,
                     "LeftArm": .32, "LeftForeArm": .19, "LeftHand": .17}
    for name, influence in participation.items():
        arm_share = {"RightArm": .45, "RightForeArm": .72, "RightHand": 1.}.get(name, 0)
        tilt = pitch * influence if arm_share else 0
        correction = (Rotation.from_euler("z", roll * arm_share, degrees=True)
                      * Rotation.from_euler("y", yaw * influence, degrees=True)
                      * Rotation.from_euler("x", tilt, degrees=True))
        rotations[ids[name]] = correction * rotations[ids[name]]
    return advance


def solve_leg(tgt, side, hip, ankle, knee_pole, rotations):
    """Place the ankle on its scaled donor contact path using actual target bone lengths."""
    upper, calf, foot = [tgt.by_name[side + n] for n in ("UpLeg", "Leg", "Foot")]
    a, b = np.linalg.norm(tgt.pos[calf]), np.linalg.norm(tgt.pos[foot])
    direction = unit(ankle - hip)
    distance = np.clip(np.linalg.norm(ankle - hip), abs(a - b) + 1e-5, a + b - 1e-5)
    projection = (a * a + distance * distance - b * b) / (2 * distance)
    pole = knee_pole - np.dot(knee_pole, direction) * direction
    if np.linalg.norm(pole) < 1e-5:
        pole = np.array([0., 0., 1.]) - direction[2] * direction
    knee = hip + direction * projection + unit(pole) * np.sqrt(max(0., a * a - projection * projection))
    end = hip + distance * direction
    rotations[upper] = aim(rotations[upper].apply(tgt.pos[calf]), knee - hip) * rotations[upper]
    rotations[calf] = aim(rotations[calf].apply(tgt.pos[foot]), end - knee) * rotations[calf]


class Soles:
    """Measure the floor from the courier's skinned boots, including the heel and toe."""
    def __init__(self, rig):
        mesh = next(n for n in rig.nodes if "skin" in n)
        skin = rig.doc["skins"][mesh["skin"]]
        joints = np.asarray(skin["joints"])
        inverse = rig.read(skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
        self.parts = []
        foot_nodes = [rig.by_name[side + part] for side in ("Left", "Right") for part in ("Foot", "ToeBase")]
        for prim in rig.doc["meshes"][mesh["mesh"]]["primitives"]:
            attr = prim["attributes"]
            xyz = rig.read(attr["POSITION"])
            refs, weights = rig.read(attr["JOINTS_0"]), rig.read(attr["WEIGHTS_0"])
            # Select boot vertices whose dominant weight is a foot or toe bone.
            dominant = refs[np.arange(len(refs)), np.argmax(weights, axis=1)]
            keep = np.isin(joints[dominant], foot_nodes)
            if not np.any(keep):
                continue
            xyz = np.column_stack((xyz[keep], np.ones(np.sum(keep))))
            refs, weights = refs[keep], weights[keep]
            local = np.einsum("vbij,vj->vbi", inverse[refs], xyz)[:, :, :3]
            self.parts.append((joints[refs], weights, local))
        if not self.parts:
            raise ValueError("Expected skinned boot vertices")
        self.rest = self.height(rig.rest_pos, rig.rest_rot)

    def height(self, positions, rotations):
        # Only the world Y row is needed to find the lowest deformed vertex.
        y_rows = np.array([rotation.as_matrix()[1] for rotation in rotations])
        return min(np.sum((np.einsum("vbi,vbi->vb", y_rows[joints], local) + positions[joints, 1])
                          * weights, axis=1).min() for joints, weights, local in self.parts)


def bake(src, tgt, source_clip, soles):
    times, poses = src.sample(source_clip, subdivisions=4)
    si, ti = src.by_name, tgt.by_name
    sh, th = si["hips"], ti["Hips"]
    # glTF distances are metres. Both skeletons face +Z with Y up. Hip height
    # includes different pelvis offsets; scale translation by articulated leg length.
    def leg_length(rig, names):
        return sum(np.linalg.norm(rig.pos[rig.by_name[name]]) for name in names)
    ratio = leg_length(tgt, ["RightLeg", "RightFoot"]) / leg_length(src, ["lowerleg.r", "foot.r"])
    # The stocky source takes wider steps than the courier. A smaller horizontal
    # ratio preserves reach and keeps planted feet within the target's leg span.
    strides = np.array([np.sqrt(ratio), ratio, np.sqrt(ratio)])
    values = {name: [] for name in BONES}
    hip_positions = []
    for t, (pos, rot) in zip(times, poses):
        delta = {name: rot[i] * src.rest_rot[i].inv() for name, i in si.items()}
        desired = {}
        for name, links in BONES.items():
            movement = delta[links[0]]
            if len(links) == 3:
                movement = blend(movement, delta[links[1]], links[2])
            desired[ti[name]] = movement * tgt.rest_rot[ti[name]]

        advance = pose_courier(source_clip, float(t), desired, ti)
        hip = tgt.rest_pos[th] + (pos[sh] - src.rest_pos[sh]) * strides
        hip[2] += advance
        for side, suffix in (("Left", ".l"), ("Right", ".r")):
            upper, foot, toe = [ti[side + n] for n in ("UpLeg", "Foot", "ToeBase")]
            s_upper, s_knee, s_foot, s_toe = [si[n + suffix] for n in ("upperleg", "lowerleg", "foot", "toes")]
            leg_hip = hip + desired[th].apply(tgt.pos[upper])
            toe_point = tgt.rest_pos[toe] + (pos[s_toe] - src.rest_pos[s_toe]) * strides
            # The stocky donor plants its feet mostly side by side. Stagger their
            # contacts along game forward so the front foot carries the strike.
            toe_point[2] += .19 if side == "Right" else -.13
            ankle = toe_point - desired[foot].apply(tgt.pos[toe])
            s_axis = unit(pos[s_foot] - pos[s_upper])
            s_knee_offset = pos[s_knee] - pos[s_upper]
            pole = s_knee_offset - s_axis * np.dot(s_axis, s_knee_offset)
            # The source nearly locks its knees at the top of the swing. Give
            # the otherwise ambiguous bend plane a stable anterior reference.
            forward = delta["hips"].apply([0., 0., 1.])
            pole += .06 * unit(forward - s_axis * np.dot(s_axis, forward))
            solve_leg(tgt, side, leg_hip, ankle, pole, desired)

        local = tgt.quat.copy()
        for name in BONES:
            i = ti[name]
            p = tgt.parent[i]
            parent_rot = desired.get(p, tgt.rest_rot[p])
            q = (parent_rot.inv() * desired[i]).as_quat()
            # q and -q are equivalent; keep written keys on the same hemisphere.
            if values[name] and np.dot(q, values[name][-1]) < 0:
                q = -q
            values[name].append(q)
            local[i] = q
        parent = tgt.parent[th]
        translations = tgt.pos.copy()
        translations[th] = tgt.rest_rot[parent].inv().apply(hip - tgt.rest_pos[parent])
        foot_pos, foot_rot = tgt.world_pose(translations, local)
        # Both chosen strikes are played on the ground. The shorter donor's
        # little hop grows visibly on long legs; let the supporting sole carry weight.
        correction = np.array([0., soles.rest - soles.height(foot_pos, foot_rot), 0.])
        hip_positions.append(translations[th] + tgt.rest_rot[parent].inv().apply(correction))
    return times, values, hip_positions


def export(source, target, output):
    if hashlib.sha256(source.read_bytes()).hexdigest() != SOURCE_HASH:
        raise ValueError("Expected the original KayKit free 1.1 medium melee GLB")
    src, tgt = Rig(source), Rig(target)
    blade = tgt.by_name["StudySword_Blade"]
    primary_axis = tgt.rest_rot[blade].apply([0., 0., 1.])
    source_axis = src.rest_rot[src.by_name["handslot.r"]].apply([0., 1., 0.])
    if tgt.parent[blade] != tgt.by_name["RightHand"] or np.dot(primary_axis, source_axis) < .9999:
        raise ValueError("Target blade and KayKit hand socket must align in their rest poses")
    soles = Soles(tgt)
    nodes = [{"name": name} for name in BONES]
    doc = {"asset": {"version": "2.0", "generator": "Courier combat retarget"},
           "scene": 0, "scenes": [{"nodes": list(range(len(nodes)))}], "nodes": nodes,
           "animations": [], "bufferViews": [], "accessors": [], "buffers": [{"byteLength": 0}]}
    data = bytearray()
    for output_clip, input_clip in CLIPS.items():
        times, quats, hips = bake(src, tgt, input_clip, soles)
        clock = IO["append_array"](doc, data, times[:, None], "SCALAR")
        clip = {"name": output_clip, "channels": [], "samplers": []}
        tracks = [(i, "rotation", quats[node["name"]], "VEC4") for i, node in enumerate(nodes)]
        tracks.append((list(BONES).index("Hips"), "translation", hips, "VEC3"))
        for i, path, arr, kind in tracks:
            accessor = IO["append_array"](doc, data, np.asarray(arr), kind)
            clip["channels"].append({"sampler": len(clip["samplers"]), "target": {"node": i, "path": path}})
            clip["samplers"].append({"input": clock, "output": accessor, "interpolation": "LINEAR"})
        doc["animations"].append(clip)
    IO["write_glb"](doc, data, output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="KayKit Free 1.1 zip or the original medium melee GLB")
    parser.add_argument("target", type=Path, help="prepared silver courier finger-grip.glb")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    if args.source.suffix.lower() == ".zip":
        with TemporaryDirectory() as folder, ZipFile(args.source) as archive:
            source = Path(folder) / "medium.glb"
            source.write_bytes(archive.read(SOURCE_MEMBER))
            export(source, args.target, args.output)
    else:
        export(args.source, args.target, args.output)
