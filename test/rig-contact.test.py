"""Discover the distributable Blender integration suite in the repository test runner."""
from pathlib import Path
import runpy

suite = Path(__file__).resolve().parents[1] / "skills" / "asset-3d-pipeline" / "tests" / "rig-contact.py"
runpy.run_path(str(suite), run_name="__main__")
