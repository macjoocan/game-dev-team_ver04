"""Run from the normal test suite or directly inside Blender."""
import importlib.util
import math
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import unittest

in_blender = importlib.util.find_spec("bpy") is not None
skip_reason = "Blender unavailable; rig contact integration checks require Blender"
if not in_blender:
    override = os.environ.get("BLENDER_BIN")
    binary = shutil.which(override or "blender")
    if binary is None and not override and os.name == "nt":
        base = Path(os.environ.get("ProgramFiles", "C:/Program Files")) / "Blender Foundation"
        binary = next(iter(sorted(base.glob("Blender */blender.exe"), reverse=True)), None)
    if binary is not None:
        sys.exit(subprocess.call([str(binary), "-b", "-t", "2", "--factory-startup",
                                  "--python-exit-code", "1", "-P", str(Path(__file__).resolve())]))
else:
    import numpy as np
    SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
    checker = runpy.run_path(str(SCRIPTS / "blender-rig-check.py"))
    smoother = runpy.run_path(str(SCRIPTS / "smooth-joint-transition.py"))


@unittest.skipUnless(in_blender, skip_reason)
class ContactTests(unittest.TestCase):
    def test_uniform_motion_is_visible(self):
        xy = np.zeros((11, 2))
        window = checker["stance_windows"](np.ones(11, dtype=bool), 8)
        self.assertEqual(window, [[8, 18]])
        self.assertEqual(checker["anchor_distance"](xy, 8, window), 0.0)
        xy[:, 0] = np.linspace(0, 0.10, 11)
        self.assertEqual(checker["anchor_distance"](xy, 8, window), 10.0)
        self.assertIsNone(checker["anchor_distance"](xy, 8, [[8, 8]]))
        self.assertIsNone(checker["anchor_distance"](xy, 8, []))

    def test_root_translation_and_rotation(self):
        xy = np.array([[0.0, 1.0], [1.0, 0.0]])
        fixed = checker["world_positions"](xy, 2, [[2, 0, 0, 0], [3, 0, 0, 90]])
        self.assertEqual(checker["anchor_distance"](fixed, 2, [[2, 3]]), 0.0)
        xy = np.array([[0.0, 0.0], [-1.0, 0.0]])
        fixed = checker["world_positions"](xy, 2, [[2, 0, 0, 0], [3, 1, 0, 0]])
        self.assertEqual(checker["anchor_distance"](fixed, 2, [[2, 3]]), 0.0)
        scaled = checker["world_positions"](xy, 2, [[2, 0, 0, 0, 2], [3, 2, 0, 0, 2]])
        self.assertEqual(checker["anchor_distance"](scaled, 2, [[2, 3]]), 0.0)
        with self.assertRaises(ValueError):
            checker["world_positions"](xy, 2, [[2, 0, 0, 0], [4, 1, 0, 0]])
        with self.assertRaises(ValueError):
            checker["world_positions"](xy, 2, [[2, 0, math.nan, 0], [3, 1, 0, 0]])
        with self.assertRaises(ValueError):
            checker["anchor_distance"](xy, 2, [[1, 2]])

    def test_sword_is_a_rigid_attachment(self):
        body, sword = {"name": "body"}, {"name": "sword"}
        doc = {"nodes": [{"mesh": 1}, {"mesh": 0, "skin": 0}], "meshes": [body, sword]}
        self.assertEqual(smoother["skinned_meshes"](doc), [body])
        doc["nodes"].append({"mesh": 0})
        with self.assertRaises(ValueError):
            smoother["skinned_meshes"](doc)


if __name__ == "__main__":
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(ContactTests)
    if not unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful():
        raise AssertionError("Rig contact regression")
    if not in_blender:
        print("SKIP: " + skip_reason)
        sys.exit(77)
