from pathlib import Path
import numpy as np
import json
from PIL import Image
from scipy import ndimage
import trimesh

w = Path(__file__).resolve().parent
s = np.asarray(Image.open(w / "nova.png"))[:, :, 3] > 125


def raster(x, y):
    m = np.zeros((1024, 600), bool)
    m[np.clip(y.astype(int), 0, 1023), np.clip(x.astype(int), 0, 599)] = 1
    return ndimage.binary_fill_holes(ndimage.binary_dilation(m, iterations=4))


def iou(a, b):
    return round((a & b).sum() / (a | b).sum(), 4)


data = {}
for seed in [416, 932]:
    m = trimesh.load(w / f"raw{seed}.ply", process=False)
    parts = sorted(m.split(only_watertight=False), key=lambda k: -len(k.faces))
    p = parts[0].vertices * [1, -1, 1]
    p -= (p.max(0) + p.min(0)) / 2
    p *= 952 / np.ptp(p[:, 1])
    x, y, d = p.T
    y += 500
    front = raster(x + 286, y)
    side = raster(300 - d, y)
    t = s[:, :600].copy()
    t[:, 550:] = 0
    side_t = s[:, 474:1074].copy()
    side_t[:, :85] = 0
    side_t[:, 505:] = 0
    # Same input mask, scaling and four-pixel point radius for both candidates.
    data[str(seed)] = dict(
        raw_faces=len(m.faces),
        components=len(parts),
        largest=len(parts[0].faces),
        front=iou(front, t),
        side=iou(side, side_t),
        headSide=iou(side[:395], side_t[:395]),
        watertight=bool(parts[0].is_watertight),
    )
print(data)
(w / "candidates.json").write_text(json.dumps(data, indent=2))
