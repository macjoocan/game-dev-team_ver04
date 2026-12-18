"""Check the shipped add-ons, including the actual GLB animation list."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
BLENDER = shutil.which(os.environ.get("BLENDER_BIN") or "blender")
if not BLENDER and sys.platform == "darwin" and not os.environ.get("BLENDER_BIN"):
    BLENDER = shutil.which("/Applications/Blender.app/Contents/MacOS/Blender")


class AddonTests(unittest.TestCase):
    def test_packaged_sources(self):
        subprocess.run([sys.executable, "blender-addons/build_zips.py", "--check"], cwd=ROOT, check=True)

    @unittest.skipUnless(BLENDER, "Set BLENDER_BIN to run Blender integration checks")
    def test_glb_selection_and_registration(self):
        subprocess.run([BLENDER, "-b", "--factory-startup", "--python-exit-code", "1",
                        "-P", "blender-addons/smoke.py"], cwd=ROOT, check=True, timeout=180)


if __name__ == "__main__":
    unittest.main()
