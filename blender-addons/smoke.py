"""Run in a disposable Blender background session with --factory-startup."""
import importlib
import sys
import tempfile
import zipfile
from pathlib import Path

import bpy

root = Path(__file__).resolve().parent
sys.path.insert(0, str(root))
from build_zips import PACKS, package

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
            addon.register()
        for key in ("crt_rig", "lc_rig"):
            assert hasattr(bpy.context.scene, key)
        assert bpy.ops.crt_rig.attach_selected.get_rna_type()
        assert bpy.ops.crt_rig.hand_scan.get_rna_type()
        for addon in reversed(addons):
            addon.unregister()
        assert not hasattr(bpy.context.scene, "crt_rig")
        assert not hasattr(bpy.context.scene, "lc_rig")
        print("PASS", bpy.app.version_string, "cycle", cycle, *PACKS)
