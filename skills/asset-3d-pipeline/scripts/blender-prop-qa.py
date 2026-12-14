"""Run blender-skills mesh checks on named objects from a GLB in a headless Blender."""
import argparse
import hashlib
import json
from pathlib import Path
import sys

import bpy


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run(args):
    if not bpy.app.background:
        raise ValueError("Run this importer in a separate background Blender process")
    source = args.model.resolve()
    if not source.is_file() or source.suffix.lower() != ".glb":
        raise ValueError(f"Expected a GLB file: {source}")
    scripts = args.checkout.resolve() / "skills/blender-asset-qa/scripts"
    if not (scripts / "qa_check.py").is_file():
        raise ValueError(f"Missing blender-skills checkout: {scripts}")
    sys.path.insert(0, str(scripts))
    import qa_check

    bpy.ops.wm.read_factory_settings(use_empty=True)
    if "FINISHED" not in bpy.ops.import_scene.gltf(filepath=str(source)):
        raise RuntimeError("GLB import failed")
    by_name = {obj.name: obj for obj in bpy.context.scene.objects if obj.type == "MESH"}
    missing = sorted(set(args.objects) - by_name.keys())
    if missing:
        raise ValueError(f"Missing mesh objects: {missing}. Available: {sorted(by_name)}")
    result = qa_check.run(objects=args.objects, profile="game")
    if set(result.get("objects", {})) != set(args.objects):
        raise ValueError("Upstream did not report every requested mesh")
    skipped = any("checks skipped" in message for message in result["warnings"])
    return {
        "model": source.name, "modelSha256": digest(source),
        "blender": bpy.app.version_string, "profile": "game",
        "toolFileSha256": digest(scripts / "qa_check.py"),
        "objects": args.objects, "completeGeometryCheck": not skipped,
        "result": result,
    }, 3 if skipped else (0 if result["pass"] else 1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model", type=Path)
    parser.add_argument("--checkout", type=Path, default=Path(".art-tools/blender-skills"))
    parser.add_argument("--objects", nargs="+", required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    try:
        report, code = run(args)
    except Exception as exc:
        report, code = {"completeGeometryCheck": False, "error": str(exc)}, 3
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"mesh QA: {code} -> {args.out}", flush=True)
    raise SystemExit(code)


if __name__ == "__main__":
    main()
