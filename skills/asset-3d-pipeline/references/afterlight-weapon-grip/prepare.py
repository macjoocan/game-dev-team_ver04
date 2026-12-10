"""Build the AFTERLIGHT grip comparison beside an existing first-slash review."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import runpy
import shutil
from tempfile import TemporaryDirectory

import numpy as np
from scipy.spatial.transform import Rotation

HERE = Path(__file__).resolve().parent
SCRIPTS = HERE.parents[1] / "scripts"
IO = runpy.run_path(str(SCRIPTS / "bake-motion-transition.py"))


def append_pose(doc, data, source, profile, timing):
    offsets = profile["localRotationOffsetsDeg"]
    candidate = {"name": profile["clip"], "channels": [], "samplers": []}
    fps = timing["fps"]
    frames = np.arange(timing["lastFrame"] + 1, dtype=float) / fps
    keys = np.asarray(timing["influenceKeys"])
    strength = np.interp(frames, keys[:, 0], keys[:, 1])
    strength = strength * strength * (3 - 2 * strength)
    used = set()
    for channel in source["channels"]:
        target = channel["target"]
        bone = doc["nodes"][target["node"]].get("name")
        sampler = dict(source["samplers"][channel["sampler"]])
        if bone in offsets and target["path"] == "rotation":
            if bone in used or sampler.get("interpolation") != "STEP":
                raise ValueError(f"Expected one stepped rotation track for {bone}")
            used.add(bone)
            original = IO["accessor"](doc, data, sampler["input"])[:, 0].copy()
            values = IO["accessor"](doc, data, sampler["output"]).copy()
            clock = np.union1d(original, frames.astype("<f4"))
            before = IO["sample_track"](original, values, "rotation", "STEP", clock)
            weight = np.interp(clock, frames, strength)
            delta = Rotation.from_rotvec(np.deg2rad(offsets[bone])[None, :] * weight[:, None])
            after = (Rotation.from_quat(before) * delta).as_quat()
            after[weight < 1e-8] = before[weight < 1e-8]
            sampler["input"] = IO["append_array"](doc, data, clock, "SCALAR")
            sampler["output"] = IO["append_array"](doc, data, after, "VEC4")
        candidate["channels"].append({**channel, "sampler": len(candidate["samplers"])})
        candidate["samplers"].append(sampler)
    if used != set(offsets):
        raise ValueError(f"Missing finger tracks for {profile['clip']}")
    doc["animations"].append(candidate)


def build(review_root):
    recipe = json.loads((HERE / "courier-grips.json").read_text(encoding="utf8"))
    source_file = review_root / "impact-review" / "follow-through.glb"
    # Vertex numbers, skin weights and quaternion offsets belong to this specific rig.
    if hashlib.sha256(source_file.read_bytes()).hexdigest() != recipe["sourceSha256"]:
        raise ValueError("입력 GLB가 은발 전령의 기준 모델과 다릅니다. 이 모델용 그립을 다시 측정하세요.")
    doc, data = IO["read_glb"](source_file)
    source = next(a for a in doc["animations"] if a["name"] == recipe["sourceClip"])
    skin = recipe["skin"]
    primitive = doc["meshes"][skin["mesh"]]["primitives"][skin["primitive"]]
    weights = IO["accessor"](doc, data, primitive["attributes"]["WEIGHTS_0"]).copy()
    for index, new_weights in skin["replacements"]:
        weights[index] = new_weights
    primitive["attributes"]["WEIGHTS_0"] = IO["append_array"](doc, data, weights, "VEC4")
    for profile in recipe["profiles"]:
        append_pose(doc, data, source, profile, recipe["timing"])

    destination = review_root / "hand-bones"
    destination.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix=".build-grips-", dir=destination) as temporary:
        stage = Path(temporary)
        IO["write_glb"](doc, data, stage / "finger-grip.glb")
        for name in ("index.html", "viewer.html", "hand-view.mjs", "hand-props.mjs", "hand-crop.mjs",
                     "combat.html", "combat-view.mjs", "combat-replay.mjs", "combat-input.json",
                     "combat-phrasing.mjs", "combat-phrasing.json", "motion-source/courier-melee.glb"):
            (stage / name).parent.mkdir(exist_ok=True)
            shutil.copyfile(HERE / name, stage / name)
        shutil.copyfile(SCRIPTS / "weapon-attachment.mjs", stage / "weapon-attachment.mjs")
        for filename in stage.rglob("*"):
            if filename.is_file():
                target = destination / filename.relative_to(stage)
                target.parent.mkdir(exist_ok=True)
                os.replace(filename, target)
    return destination / "viewer.html"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("review_root", type=Path, help="folder containing the existing impact-review")
    print(build(parser.parse_args().review_root.resolve()))
