"""Append two playable TRS animation sequences to an embedded GLB (NumPy, SciPy).

python bake-motion-transition.py source.glb sequence.json candidate.glb
Sequence: fps, name, outputInterpolation (STEP or LINEAR), optional root node name,
segments [{clip, start (source seconds), frames (output samples), speed, blendFrames}].
The first unmodified incoming sample is at local index blendFrames. Positions use
glTF metres and Y up. An explicit motion root retains planar travel and heading.
For stepped animation choose STEP and the game's display cadence for the bake.
"""
import argparse
import json
import os
import struct
import tempfile
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation, Slerp


DEFAULT = {"translation": [0, 0, 0], "rotation": [0, 0, 0, 1], "scale": [1, 1, 1]}
SIZE = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
DTYPES = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}


def read_glb(path):
    raw = Path(path).read_bytes()
    magic, version, length, n, tag = struct.unpack_from("<4s4I", raw)
    if (magic, version, length, tag) != (b"glTF", 2, len(raw), 0x4E4F534A):
        raise ValueError("Expected a valid GLB 2 header")
    size, tag = struct.unpack_from("<II", raw, 20 + n)
    doc = json.loads(raw[20:20+n])
    if tag != 0x004E4942 or size != len(raw)-28-n or len(doc["buffers"]) != 1 or "uri" in doc["buffers"][0]:
        raise ValueError("Expected one embedded BIN chunk")
    return doc, bytearray(raw[28+n:])


def accessor(doc, data, index):
    a = doc["accessors"][index]
    if "sparse" in a or "bufferView" not in a:
        raise ValueError("This baker requires non-sparse accessors")
    view = doc["bufferViews"][a["bufferView"]]
    if view["buffer"] != 0 or a.get("normalized") or view.get("extensions"):
        raise ValueError(f"Unsupported accessor encoding {index}")
    dim, dtype = SIZE[a["type"]], np.dtype(DTYPES[a["componentType"]])
    stride = view.get("byteStride", dim*dtype.itemsize)
    offset = a.get("byteOffset", 0)
    if (a["count"] < 1 or stride < dim*dtype.itemsize or offset < 0
            or offset + (a["count"]-1)*stride + dim*dtype.itemsize > view["byteLength"]):
        raise ValueError(f"Invalid bounds in accessor {index}")
    return np.ndarray((a["count"], dim), dtype, data, view.get("byteOffset", 0)+offset, (stride, dtype.itemsize))


def sample_track(times, values, kind, method, query):
    if not np.isfinite(times).all() or not np.isfinite(values).all() or np.any(np.diff(times) <= 0):
        raise ValueError("Non-finite samples or non-increasing source times")
    if method not in ("LINEAR", "STEP"):
        raise ValueError(f"Unsupported interpolation {method}")
    if method == "STEP" or len(times) == 1:
        # Compare the integer output clock on the same float32 grid as glTF inputs.
        indices = np.searchsorted(times, query.astype("<f4"), side="right") - 1
        return values[np.clip(indices, 0, len(times)-1)].astype(float)
    query = np.clip(query, times[0], times[-1])
    if kind == "rotation":
        return Slerp(times, Rotation.from_quat(values))(query).as_quat()
    return np.column_stack([np.interp(query, times, component) for component in values.T])


def static_parent(doc, root, tracks):
    parents = {child: i for i, n in enumerate(doc["nodes"]) for child in n.get("children", [])}
    result = np.eye(4)
    while root in parents:
        root = parents[root]
        n = doc["nodes"][root]
        if any(i == root for i, _ in tracks):
            raise ValueError("Choose a motion root with static ancestors")
        if "matrix" in n:
            mat = np.asarray(n["matrix"]).reshape(4, 4).T
        else:
            mat = np.eye(4)
            mat[:3, :3] = Rotation.from_quat(n.get("rotation", DEFAULT["rotation"])).as_matrix() @ np.diag(n.get("scale", DEFAULT["scale"]))
            mat[:3, 3] = n.get("translation", DEFAULT["translation"])
        result = mat @ result
    return result


def align_root(part, previous, root, parent):
    p = part[root, "translation"]
    r = Rotation.from_quat(part[root, "rotation"])
    basis = parent[:3, :3]
    scale = np.linalg.norm(basis[:, 0])
    if scale <= 0 or np.linalg.det(basis) <= 0 or not np.allclose(basis.T @ basis, np.eye(3)*scale**2, atol=1e-6):
        raise ValueError("Motion-root ancestor must have positive uniform scale")
    basis_rot = Rotation.from_matrix(basis / scale)
    delta = basis_rot * Rotation.from_quat(previous[root, "rotation"][-1]) * r[0].inv() * basis_rot.inv()
    twist = delta.as_quat()[[1, 3]]
    if np.linalg.norm(twist) < 1e-8:
        raise ValueError("Motion-root heading is ambiguous at the switch")
    yaw = Rotation.from_quat([0, twist[0], 0, twist[1]])
    local_yaw = basis_rot.inv() * yaw * basis_rot
    origin = basis @ p[0]
    anchor = basis @ previous[root, "translation"][-1]
    anchor[1] = origin[1]
    part[root, "translation"] = np.linalg.solve(basis, (yaw.apply(p @ basis.T-origin)+anchor).T).T
    part[root, "rotation"] = (local_yaw * r).as_quat()


def correct_track(history, incoming, count, kind, held_out=False, held_in=False):
    """Continue the last displayed velocity. Cubic offset reaches zero with zero slope."""
    if kind == "rotation":
        old = Rotation.from_quat(history[-2:])
        step = Rotation.identity() if held_out else old[1] * old[0].inv()
        predicted = step * old[1]
        desired = Rotation.from_quat(incoming[:2])
        first = (predicted * desired[0].inv()).as_rotvec()
        second = ((step * predicted) * desired[0 if held_in else 1].inv()).as_rotvec()
        # Keep the neighbouring rotation log on the same branch around 180 degrees.
        angle = np.linalg.norm(second)
        if angle > 1e-9:
            alternatives = [second + k*2*np.pi*second/angle for k in (-1, 0, 1)]
            second = min(alternatives, key=lambda v: np.linalg.norm(v-first))
    else:
        step = np.zeros_like(history[-1]) if held_out else history[-1] - history[-2]
        predicted = history[-1] + step
        first = predicted - incoming[0]
        second = predicted + step - incoming[0 if held_in else 1]
    u = np.arange(count, dtype=float)[:, None] / count
    offset = (1 - 3*u**2 + 2*u**3)*first + count*u*(1-u)**2*(second-first)
    result = incoming.copy()
    if kind == "rotation":
        result[:count] = (Rotation.from_rotvec(offset) * Rotation.from_quat(incoming[:count])).as_quat()
    else:
        result[:count] += offset
    return result


def sequences(doc, data, spec):
    fps = spec["fps"]
    if not np.isfinite(fps) or fps <= 0 or len(spec["segments"]) < 2:
        raise ValueError("A transition needs a positive fps and at least two segments")
    clips, keys = [], set()
    for seg in spec["segments"]:
        matches = [a for a in doc["animations"] if a.get("name") == seg["clip"]]
        if len(matches) != 1:
            raise ValueError(f"Clip missing or ambiguous: {seg['clip']}")
        tracks = {}
        for c in matches[0]["channels"]:
            target = c["target"]
            key = target["node"], target["path"]
            if key[1] not in DEFAULT or "matrix" in doc["nodes"][key[0]] or key in tracks:
                raise ValueError(f"Expected one TRS channel per target: {key}")
            sampler = matches[0]["samplers"][c["sampler"]]
            times = accessor(doc, data, sampler["input"])[:, 0]
            values = accessor(doc, data, sampler["output"])
            tracks[key] = times, values, sampler.get("interpolation", "LINEAR")
        clips.append(tracks)
        keys.update(tracks)
    root, parent = None, None
    if spec.get("root") is not None:
        matches = [i for i, n in enumerate(doc["nodes"]) if n.get("name") == spec["root"]]
        if len(matches) != 1:
            raise ValueError("The motion-root name must be unique")
        root = matches[0]
        if "matrix" in doc["nodes"][root]:
            raise ValueError("The motion root must use TRS, not a static matrix")
        keys.update([(root, "translation"), (root, "rotation")])
        parent = static_parent(doc, root, keys)
    straight, inertial = {}, {}
    for index, (tracks, seg) in enumerate(zip(clips, spec["segments"])):
        frames, blend = seg["frames"], seg.get("blendFrames", 0)
        if (type(frames) is not int or frames < 2 or type(blend) is not int
                or blend < 0 or blend >= frames or (index == 0 and blend)):
            raise ValueError(f"Invalid frames or blend window in {seg['clip']}")
        speed = seg.get("speed", 1)
        sample = seg.get("start", 0) + np.arange(frames) * speed / fps
        if (not np.isfinite(sample).all() or speed <= 0 or sample[0] < 0
                or sample[-1] > max(a[-1] for a, _, _ in tracks.values()) + 1e-5):
            raise ValueError(f"Requested samples outside {seg['clip']}")
        part = {}
        for key in sorted(keys):
            node, kind = key
            t = tracks.get(key)
            part[key] = (sample_track(t[0], t[1], kind, t[2], sample) if t else
                         np.tile(doc["nodes"][node].get(kind, DEFAULT[kind]), (frames, 1)).astype(float))
        if index and root is not None:
            align_root(part, straight, root, parent)
        for key, value in part.items():
            edited = value
            if blend and key[0] != root:
                # A stepped pose is held until its next authored key. The jump into
                # the held pose is not a velocity to extrapolate into the next clip.
                previous = clips[index-1].get(key)
                current = tracks.get(key)
                edited = correct_track(inertial[key], value, blend, key[1],
                                       held_out=previous is None or previous[2] == "STEP",
                                       held_in=current is None or current[2] == "STEP")
            if key[1] == "scale" and np.any(edited[:blend] * value[:blend] <= 0):
                raise ValueError("Blending crossed a zero scale; shorten the blend or check the source")
            straight[key] = np.vstack((straight[key], value)) if index else value
            inertial[key] = np.vstack((inertial[key], edited)) if index else edited
    return straight, inertial


def append_array(doc, data, array, typ):
    arr = np.asarray(array, dtype="<f4")
    data.extend(b"\0" * (-len(data) % 4))
    view = {"buffer": 0, "byteOffset": len(data), "byteLength": arr.nbytes}
    doc["bufferViews"].append(view)
    data.extend(arr.tobytes())
    acc = {"bufferView": len(doc["bufferViews"])-1, "componentType": 5126, "count": len(arr), "type": typ}
    if typ == "SCALAR":
        acc.update(min=[float(arr.min())], max=[float(arr.max())])
    doc["accessors"].append(acc)
    return len(doc["accessors"])-1


def append_follow_through(doc, data, spec):
    """Add a stepped upper-body recovery, sharing all unaffected glTF accessors."""
    rule = spec["followThrough"]
    fps, hit, end = spec["fps"], rule["contactFrame"], rule["returnFrame"]
    caps, carry = rule["maxCarryDegrees"], rule["carryFraction"]
    if (not all(isinstance(n, int) and n > 0 for n in (fps, hit, end))
            or end < hit + 3 or not 0 <= carry <= 1 or not caps
            or any(not np.isfinite(v) or not 0 <= v <= 90 for v in caps.values())):
        raise ValueError("Invalid follow-through sampling window or joint limits")
    matches = [a for a in doc["animations"] if a.get("name") == spec["clip"]]
    if len(matches) != 1 or not spec["name"] or any(a.get("name") == spec["name"] for a in doc["animations"]):
        raise ValueError("The source clip must be unique and the output clip name must be new")
    source = matches[0]
    result = {**source, "name": spec["name"], "channels": [], "samplers": []}
    found = set()
    for channel in source["channels"]:
        target = channel["target"]
        bone = doc["nodes"][target["node"]].get("name")
        sampler = dict(source["samplers"][channel["sampler"]])
        if bone in caps and target["path"] == "rotation":
            if bone in found or sampler.get("interpolation") != "STEP":
                raise ValueError(f"Expected one stepped rotation track for {bone}")
            found.add(bone)
            times = accessor(doc, data, sampler["input"])[:, 0].copy()
            values = accessor(doc, data, sampler["output"]).copy()
            if times[0] > (hit-1)/fps or times[-1] < np.float32(end/fps):
                raise ValueError(f"Recovery window is outside the track for {bone}")
            incoming = sample_track(times, values, "rotation", "STEP", np.array([(hit-1)/fps, hit/fps]))
            before, contact = Rotation.from_quat(incoming)
            step = (contact * before.inv()).as_rotvec()
            angle = np.linalg.norm(step)
            extra = min(carry, np.deg2rad(caps[bone]) / angle) if angle > 1e-10 else 0
            carried = Rotation.from_rotvec(extra * step) * contact
            clock = np.union1d(times, (np.arange(hit+1, end+1)/fps).astype("<f4"))
            poses = sample_track(times, values, "rotation", "STEP", clock)
            # The end key and all samples outside the edit retain their source poses.
            for i, t in enumerate(clock):
                if not np.float32((hit+1)/fps) <= t < np.float32(end/fps):
                    continue
                phase = np.clip((float(t)*fps-hit-1)/(end-hit-1), 0, 1)
                ease = phase*phase*(3-2*phase)
                goal = Rotation.from_quat(poses[i])
                poses[i] = (Rotation.from_rotvec((goal*carried.inv()).as_rotvec()*ease)*carried).as_quat()
            sampler["input"] = append_array(doc, data, clock, "SCALAR")
            sampler["output"] = append_array(doc, data, poses, "VEC4")
        result["channels"].append({**channel, "sampler": len(result["samplers"])})
        result["samplers"].append(sampler)
    if set(caps) != found:
        raise ValueError(f"Missing rotation tracks: {sorted(set(caps)-found)}")
    doc["animations"].append(result)
    return [result["name"]]


def bake(src, spec, out):
    if src.resolve() == out.resolve() or (out.exists() and src.samefile(out)):
        raise ValueError("Choose a separate GLB candidate")
    doc, data = read_glb(src)
    if "followThrough" in spec:
        names = append_follow_through(doc, data, spec)
        write_glb(doc, data, out)
        return names
    candidates = sequences(doc, data, spec)
    interpolation = spec.get("outputInterpolation")
    if interpolation not in ("STEP", "LINEAR"):
        raise ValueError("Output interpolation must be STEP or LINEAR")
    names = [spec["name"] + suffix for suffix in ("_Cut", "_Inertial")]
    if any(a.get("name") in names for a in doc["animations"]):
        raise ValueError("Candidate animation already exists")
    times = np.arange(sum(s["frames"] for s in spec["segments"])) / spec["fps"]
    t = append_array(doc, data, times, "SCALAR")
    for name, candidate in zip(names, candidates):
        channels, samplers = [], []
        for (node, path), values in sorted(candidate.items()):
            if path == "rotation":
                values = Rotation.from_quat(values).as_quat()
                sign = np.where(np.sum(values[1:] * values[:-1], axis=1) < 0, -1, 1)
                values[1:] *= np.cumprod(sign)[:, None]
            a = append_array(doc, data, values, "VEC4" if path == "rotation" else "VEC3")
            channels.append({"sampler": len(samplers), "target": {"node": node, "path": path}})
            samplers.append({"input": t, "output": a, "interpolation": interpolation})
        doc["animations"].append({"name": name, "channels": channels, "samplers": samplers})
    write_glb(doc, data, out)
    return names


def write_glb(doc, data, out):
    doc["buffers"][0]["byteLength"] = len(data)
    head = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode()
    head += b" " * (-len(head) % 4)
    blob = (struct.pack("<4s4I", b"glTF", 2, 28+len(head)+len(data), len(head), 0x4E4F534A)
            + head + struct.pack("<II", len(data), 0x004E4942) + data)
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=out.parent, delete=False) as fp:
        tmp = fp.name
        try:
            fp.write(blob)
            fp.close()
            os.replace(tmp, out)
        finally:
            Path(tmp).unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for path in ("source", "spec", "output"):
        parser.add_argument(path, type=Path)
    args = parser.parse_args()
    print(json.dumps(bake(args.source, json.loads(args.spec.read_text(encoding="utf-8-sig")), args.output)))
