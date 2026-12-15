import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "skills/asset-3d-pipeline/scripts/probe-metrics.py"


class CoverageTest(unittest.TestCase):
    def test_missing_clip_is_reported_for_each_candidate(self):
        with tempfile.TemporaryDirectory() as work:
            for key in ("Walk", "Run"):
                for name, clip in [("a", "Run"), ("b", key)]:
                    data = {"candidate": name, "clips": {clip: {"frames": 15, "ground_pen_cm": 0.125}}}
                    Path(work, name+".json").write_text(json.dumps(data))
                result = subprocess.run([sys.executable, str(SCRIPT), "--rig-check", "a.json",
                                         "--rig-check", "b.json", "--keys", "Run", "--out", "out.json"],
                                        cwd=work, capture_output=True)
                self.assertEqual(result.returncode, 0 if key == "Run" else 3, result.stderr)
                report = json.loads(Path(work, "out.json").read_text(encoding="utf-8"))
                self.assertEqual(report["missing"], [] if key == "Run" else ["b:Run"])
                self.assertEqual(len(report["candidates"]), 2)


if __name__ == "__main__":
    unittest.main()
