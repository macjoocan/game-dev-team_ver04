"""Run in a disposable Blender background session with --factory-startup."""
import importlib
import json
import struct
import sys
import tempfile
import zipfile
from pathlib import Path

import addon_utils
import bpy

root = Path(__file__).resolve().parent
sys.path.insert(0, str(root))
from build_zips import PACKS, package


def check_glb_selection(addon, tmp):
    source = root.parent / "samples/motion-court/source-motion/AnimationLibrary_Godot_Standard.glb"
    bpy.context.scene.crt_rig.source_path = str(source)
    assert bpy.ops.crt_rig.import_model() == {"FINISHED"}
    settings = bpy.context.scene.crt_rig
    settings.export_dir = tmp
    arm = settings.target
    actions = addon.rig_actions(arm)
    names = {action[addon.TAKE_KEY] for action in actions}
    assert len(names) == 46 and {"Walk_Loop", "Sword_Attack"} <= names
    ad = arm.animation_data

    def snapshot():
        return (ad.action, ad.action_slot, ad.use_nla, bpy.context.active_object,
                set(bpy.context.selected_objects),
                [(t.name, t.mute, t.is_solo, [s.action for s in t.strips]) for t in ad.nla_tracks])

    original = snapshot()
    for selected, include in [({"Walk_Loop"}, True), ({"Walk_Loop", "Sword_Attack"}, True),
                              (set(), True), (names, False), (names, True)]:
        for action in actions:
            action[addon.EXPORT_KEY] = action[addon.TAKE_KEY] in selected
        settings.include_actions = include
        assert bpy.ops.crt_rig.export_glb() == {"FINISHED"}
        with Path(settings.last_export).open("rb") as f:
            magic, version, _, size, kind = struct.unpack("<4sIII4s", f.read(20))
            assert (magic, version, kind) == (b"glTF", 2, b"JSON")
            doc = json.loads(f.read(size))
        expected = sorted(selected) if include else []
        actual = sorted(a["name"] for a in doc.get("animations", []))
        assert actual == expected, (expected, actual)
        assert len(doc["skins"][0]["joints"]) == len(arm.data.bones)
        assert snapshot() == original, "Export changed the original rig or selection"
        assert addon.glTF2ExportUserExtension.selection is None
        print("PASS GLB clips", len(expected), "include", include)
    for action in actions:
        action[addon.EXPORT_KEY] = action[addon.TAKE_KEY] == "Walk_Loop"
    assert bpy.ops.crt_rig.export_fbx() == {"FINISHED"}
    assert snapshot() == original
    fbx = Path(settings.last_export)
    assert json.loads(fbx.with_suffix(".json").read_text(encoding="utf8"))["takes"] == ["Armature|Walk_Loop"]
    settings.source_path = str(fbx)
    assert bpy.ops.crt_rig.import_fbx() == {"FINISHED"}
    clips = addon.rig_actions(bpy.context.scene.crt_rig.target)
    assert len(clips) == 1 and clips[0][addon.TAKE_KEY] == "Walk_Loop"
    print("PASS selected FBX reimport")


with tempfile.TemporaryDirectory() as tmp:
    sys.path.insert(0, tmp)
    addons = []
    for module, version in PACKS.items():
        path = root / f"{module}-{version}.zip"
        assert path.read_bytes() == package(module)
        with zipfile.ZipFile(path) as z:
            z.extractall(tmp)
        addon = importlib.import_module(module)
        assert Path(addon.__file__).resolve().is_relative_to(Path(tmp).resolve())
        assert ".".join(map(str, addon.bl_info["version"])) == version
        addons.append(addon)
    for cycle in (1, 2):
        for addon in addons:
            assert addon_utils.enable(addon.__name__, default_set=True) is addon
        assert hasattr(bpy.context.scene, "crt_rig")
        assert not hasattr(bpy.context.scene, "lc_rig")
        assert bpy.ops.crt_rig.attach_selected.get_rna_type()
        assert bpy.ops.crt_rig.hand_scan.get_rna_type()
        if cycle == 1:
            check_glb_selection(addons[0], tmp)
            bpy.ops.object.armature_add()
            arm = bpy.context.object
            arm["lc_rest"] = json.dumps({"Bone": [[0,0,0],[0,2,0],0]})
            arm["lc_hier"] = json.dumps([["Bone",""]])
            arm["lc_source"] = "model.fbx"
            a = bpy.data.actions.new("edited")
            a["lc_rig"], a["lc_take"], a["lc_export"] = arm.name, "Original", False
            addons[0].general.attach(bpy.context, arm)
            owner = arm["crt_uuid"]
            addons[0].general.attach(bpy.context, arm)
            assert arm["crt_rest"] == arm["lc_rest"] and owner == arm["crt_uuid"]
            assert addons[0].rig_actions(arm) == [a] and a["crt_take"] == "Original" and not a["crt_export"]
            assert addons[0].extras.bone_role("DEF-upper_arm.L") == "upperarm"
            assert addons[0].extras.bone_role("mixamorig:LeftForeArm") == "forearm"
        for addon in reversed(addons):
            addon_utils.disable(addon.__name__, default_set=True)
        assert not hasattr(bpy.context.scene, "crt_rig")
        assert not hasattr(bpy.context.scene, "lc_rig")
        print("PASS", bpy.app.version_string, "cycle", cycle, *PACKS)
