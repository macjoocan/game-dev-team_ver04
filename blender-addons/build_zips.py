"""Build or check the two first-party legacy Blender add-ons."""
import argparse
import hashlib
import io
import json
import re
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PACKS = {"character_rig_tools": "0.2.0", "livecargo_crew_rig": "0.1.0"}
FILES = {"__init__.py", "extras.py", "hand.py", "probe.py", "probe_metrics.py", "GUIDE.md"}


def package(module):
    files = FILES | ({"general.py", "UPSTREAM.json"} if module == "character_rig_tools" else set())
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        for name in sorted(files):
            contents = (ROOT / module / name).read_bytes()
            text = contents.decode("utf-8-sig")
            if re.search(r"(?i)[a-z]:[\\/]+(?:users|documents and settings)[\\/]|-----BEGIN .*PRIVATE KEY-----", text):
                raise ValueError(f"Local data in {module}/{name}")
            if name.endswith(".py"):
                compile(contents, name, "exec")
            info = zipfile.ZipInfo(f"{module}/{name}", (2026, 12, 16, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, contents)
    return stream.getvalue()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    source = json.loads((ROOT / "character_rig_tools/UPSTREAM.json").read_text(encoding="utf-8"))
    for name in FILES - {"GUIDE.md"}:
        expected = source["packaged_sha256"][name]
        if hashlib.sha256((ROOT / "livecargo_crew_rig" / name).read_bytes()).hexdigest() != expected:
            raise ValueError(f"Check source fingerprint for {name}")
    for module, version in PACKS.items():
        file = ROOT / f"{module}-{version}.zip"
        data = package(module)
        if args.check:
            if file.read_bytes() != data:
                raise ValueError(f"Rebuild {file.name}")
        else:
            file.write_bytes(data)
        print(hashlib.sha256(data).hexdigest(), file.name)


if __name__ == "__main__":
    main()
