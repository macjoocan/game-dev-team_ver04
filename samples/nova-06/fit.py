from pathlib import Path
import sys
import numpy as np
import trimesh
import fast_simplification as fs
from scipy import ndimage as nd
from PIL import Image

w = Path(__file__).resolve().parent
sheet = np.asarray(Image.open(w / "nova.png"))
a = sheet[:, :, 3]
safe = nd.binary_erosion(a > 168, iterations=3)
links = nd.distance_transform_edt(~safe, return_distances=False, return_indices=True)


def uv(U, V):
    i = np.clip(np.rint(V).astype(int), 0, 1023)
    j = np.clip(np.rint(U).astype(int), 0, 1535)
    yi, xi = links[:, i, j]
    return np.stack(
        [np.where(safe[i, j], U, xi) / 1536, 1 - np.where(safe[i, j], V, yi) / 1024], 1
    )


def smooth(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def interp(x, d):
    return np.interp(x, *zip(*d))


def export(v, f):
    global allv
    # Canonical pixel coordinates x toward screen right, y down, z toward viewer.
    x, y, d = v.T
    xx = x - 286
    ax = abs(xx)
    c = v[f].mean(axis=1)
    front = c[:, 2] > 0
    Uback = 1250 - xx * np.interp(
        y, [24, 184, 390, 540, 685, 760, 820, 976], [1, 1, 1, 1, 1, 1.015, 1, 0.99]
    )
    uv1 = uv(x, y)
    uv2 = uv(Uback, y)
    fc = c[:, 0] - 286
    # Follow side hair volume while keeping the star and eyebrows only in front.
    sidechoice = (
        (abs(fc) > 143) & (c[:, 1] > 236) & (c[:, 1] < 377) & (abs(c[:, 2]) < 87)
    )
    uside = np.clip(809 - d * 0.60, 762, 910)
    uv3 = uv(uside, y)
    # Wrap the upper cap across the back. Avoid remapping a whole badge on the crown.
    cap = (y < 218) & (d < 130)
    # Sample the fabric, keeping the front emblem and the one true visor.
    sideT = smooth((d + 113) / 165) * smooth((141 - d) / 53)
    capX = 1250 - xx * (0.91 - 0.27 * sideT)
    capY = y + 9 * sideT + smooth((100 - y) / 72) * 24
    capY = np.maximum(
        capY,
        interp(
            abs(capX - 1250), [(0, 45), (50, 56), (100, 73), (140, 102), (183, 149)]
        ),
    )
    capY = np.minimum(capY, 211 - 0.00125 * (capX - 1250) ** 2)
    uv2[cap] = uv(capX, capY)[cap]
    front = np.where(
        c[:, 1] < 216,
        c[:, 2] > np.interp(c[:, 1], [28, 113, 156, 180, 216], [111, 117, 98, 73, 32]),
        front,
    )
    # Blend into the unobstructed side of the cap at high latitudes.
    upper = (y < 135) & (d < 140) & (ax > 89)
    uv1[upper] = uv(
        286 + np.sign(xx) * np.clip(ax * 0.84, 97, 157),
        np.clip(y + 5, 69 + 0.53 * np.maximum(0, ax - 110), 131),
    )[upper]
    # Keep the front cap embroidery centered and sample the collar only on the throat.
    front = np.where((c[:, 1] > 204) & (c[:, 1] < 380), c[:, 2] > 25, front)
    sidechoice &= abs(fc) > 152
    # Select the profile for the sidewalls of the boots and trouser legs.
    mid = abs(abs(fc) - 77)
    feet = (
        (c[:, 1] > 795)
        & (c[:, 1] < 974)
        & (mid > 39)
        & (c[:, 2] < 76)
        & (c[:, 2] > -46)
    )
    uv3[y > 781] = uv(745 - d * 0.88, y)[y > 781]
    sidechoice |= feet
    # Avoid footprints from the side of the sleeve and the hip pouch on the belt.
    torso = (ax < 108) & (y > 520) & (y < 577)
    ufix = (1 - smooth((ax - 66) / 34)) * xx + smooth((ax - 66) / 34) * np.sign(xx) * 68
    uv1[torso] = uv(286 + ufix, y)[torso]
    uv2[torso] = uv(1250 - ufix, y)[torso]

    uvfaces = uv1[f]
    uvfaces[~front] = uv2[f[~front]]
    uvfaces[sidechoice] = uv3[f[sidechoice]]
    # Rest-pose calibration to the same neck, waist, knees and soles.
    h = interp(
        y,
        [
            (24, 1653.5),
            (189, 1418),
            (389, 1103),
            (442, 1005),
            (459, 951),
            (552, 685),
            (560, 659),
            (684, 467),
            (750, 310),
            (805, 227),
            (898, 118),
            (976, 2),
        ],
    )
    world = np.column_stack(
        (
            xx
            * np.interp(
                y,
                [24, 389, 440, 554, 664, 690, 792, 976],
                [1.59, 1.59, 1.78, 1.73, 1.63, 1.645, 1.65, 1.63],
            ),
            -d
            * np.interp(
                y,
                [24, 389, 480, 646, 820, 910, 976],
                [1.52, 1.52, 1.56, 1.42, 1.45, 1.52, 1.6],
            )
            - np.interp(y, [24, 390, 480, 660, 820, 976], [7, 24, 17, 24, 28, 35]),
            h,
        )
    )
    arm = (
        (y > 409)
        & (y < 684)
        & (
            ax
            > np.interp(
                y, [400, 450, 500, 550, 593, 640, 685], [130, 92, 74, 86, 124, 144, 165]
            )
        )
    )
    sgn = np.where(xx < 0, -1, 1)
    # Unpose the sleeves in their local frame. The old gloves use their original bind transforms.
    along = (ax - 103) * 0.558 + (y - 445) * 0.830
    across = (ax - 103) * 0.830 - (y - 445) * 0.558
    sleeve = 212 + along * 1.88
    target = np.stack([sgn * sleeve, -d * 1.49 - 7, 1005 + across * 1.62], 1)
    blend = arm.astype(float) * smooth((along + 12) / 78)
    # Keep the scarf on the upper torso and diffuse the shoulder fold along adjacent faces.
    blend[(xx > 67) & (y < 490) & (d > 41)] = 0
    from scipy.sparse import csr_matrix

    i = f.ravel()
    j = np.roll(f, 1, 1).ravel()
    A = csr_matrix((np.ones(len(i)), (i, j)), shape=(len(v), len(v)))
    deg = np.maximum(1, A.sum(1).A1)
    # Follow connected sleeve islands below the armpit. Do not let the belt or pouch follow either hand.
    from scipy.sparse.csgraph import connected_components

    select = y > 491
    ids = np.flatnonzero(select)
    count, labels = connected_components(A[ids][:, ids], directed=False)
    for region in range(count):
        sub = ids[labels == region]
        isarm = np.median(ax[sub]) > 132 and np.percentile(y[sub], 85) > 545
        blend[sub] = float(isarm)
        if len(sub) > 200:
            print("zone", len(sub), np.median(ax[sub]), isarm)
    for _ in range(19):
        blend = 0.32 * blend + 0.68 * (A @ blend) / deg
    blend = smooth(blend)
    # Fit the wrist ring over the glove, preserving the open fingers on the rig.
    wgt = smooth((sleeve - 442) / 88) * blend
    target[:, 1] = target[:, 1] * (1 - 0.9 * wgt) + (-18 - d * 1.24) * wgt * 0.9
    target[:, 2] = (
        target[:, 2] * (1 - 0.7 * wgt) + (1005 + (across + 12) * 1.46) * 0.7 * wgt
    )
    world += blend[:, None] * (target - world)
    # keep the cuff round and aligned to the glove
    world[:, 1] += blend * 8 * smooth((along - 80) / 93)
    # Smooth out skinning noise around the elbow and under the chin.

    mask = (blend * smooth((sleeve - 401) / 92) * 0.57)[:, None]
    for j in range(6):
        world = world * (1 - mask) + mask * (A @ world) / deg[:, None]
    keep = ~((blend[f].mean(1) > 0.8) & (sleeve[f].mean(1) > 548))
    uvfaces = uvfaces[keep]
    f = f[keep]
    # Fit every cut edge to a ring inside the retained glove's wrist.
    e = np.sort(np.stack([f.ravel(), np.roll(f, 1, 1).ravel()], 1), 1)
    edges, n = np.unique(e, axis=0, return_counts=True)
    border = np.unique(edges[n == 1])
    for si in [-1, 1]:
        b = border[sgn[border] == si]
        if len(b):
            print("wrist cut", len(b), world[b].min(0), world[b].max(0))
            world[b, 0] = si * 550
            world[b, 1:] = [-19, 1006] + (world[b, 1:] - world[b, 1:].mean(0)) * 0.56

    if not len(f):
        return
    # Vertex group interpolation in rest space.
    weights = {}

    def setweight(k, a):
        weights[k] = weights.get(k, 0) + a

    a = smooth((h - 1027) / 92)
    t = smooth((h - 788) / 153)
    b = smooth((h - 612) / 182)
    leg = smooth((506 - h) / 104)
    setweight("bip_neck", a)
    setweight("bip_spine02", (1 - a) * t)
    setweight("bip_spine01", (1 - t) * b)
    setweight("Root", (1 - b) * (1 - leg))
    for k in list(weights):
        weights[k] *= 1 - blend
    for si, letter in [(-1, "R"), (1, "L")]:
        mask = sgn == si
        elbow = smooth((sleeve - 323) / 124)
        setweight("bip_arm" + letter + "02", mask * blend * (1 - elbow))
        setweight("bip_arm" + letter + "03", mask * blend * elbow)
        knee = smooth((371 - h) / 117)
        foot = smooth((194 - h) / 112)
        setweight("bip_leg" + letter + "01", leg * mask * (1 - knee))
        setweight("bip_leg" + letter + "02", leg * mask * knee * (1 - foot))
        setweight("bip_foot" + letter + "01", leg * mask * foot)
    W = np.column_stack(list(weights.values()))
    use, ind = np.unique(f.ravel(), return_inverse=True)
    F = ind.reshape(-1, 3)
    V = world[use]
    W = W[use]
    assert np.allclose(W.sum(1), 1, atol=0.001)
    # Orient using the signed volume in screen space; world transform is a reflection.
    if trimesh.Trimesh(v, f, process=False).volume > 0:
        F = F[:, ::-1]
        uvfaces = uvfaces[:, ::-1]
    allv.append((V, F, uvfaces, W))
    print("neural", len(V), len(F), flush=True)


def store():
    V = []
    F = []
    T = []
    W = []
    n = 0
    for v, f, t, b in allv:
        V.append(v)
        F.append(f + n)
        T.append(t)
        W.append(b)
        n += len(v)
    labels = ["bip_neck", "bip_spine02", "bip_spine01", "Root"]
    for l in "RL":
        labels += [
            "bip_arm" + l + "02",
            "bip_arm" + l + "03",
            "bip_leg" + l + "01",
            "bip_leg" + l + "02",
            "bip_foot" + l + "01",
        ]
    np.savez(
        w / "bind.npz",
        v=np.vstack(V),
        f=np.vstack(F),
        uv=np.vstack(T),
        weights=np.vstack(W),
        labels=labels,
    )


allv = []


def reduce(v, f, target):
    if len(f) <= target:
        return v, f
    return fs.simplify(
        v.astype("float64"), f.astype("int32"), target_count=target, agg=5
    )


def hy(seed):
    m = trimesh.load(w / ("raw" + str(seed) + ".ply"), process=False)
    parts = sorted(m.split(only_watertight=False), key=lambda k: -len(k.faces))
    m = parts[0]
    print("largest component", len(m.faces), m.bounds)
    p = m.vertices.copy() * [1, -1, 1]
    p -= (p.max(0) + p.min(0)) * 0.5
    p *= 952 / np.ptp(p[:, 1])
    p[:, :2] += [286, 500]
    p, f = reduce(p, m.faces, 115000)
    x, y, d = p.T
    # Register the brim, collar, waist, boot cuff and soles to the painted landmarks.
    x0 = (x.min() + x.max()) / 2
    y0 = y.copy()
    y[:] = interp(
        y0,
        [
            (24, 24),
            (130, 119),
            (178, 171),
            (212, 202),
            (292, 284),
            (407, 390),
            (468, 450),
            (576, 555),
            (699, 679),
            (800, 787),
            (938, 932),
            (976, 976),
        ],
    )
    x[:] = 286 + (x - x0) * interp(
        y0,
        [
            (24, 0.96),
            (150, 0.96),
            (286, 0.964),
            (390, 0.939),
            (435, 0.95),
            (537, 0.965),
            (578, 0.951),
            (685, 0.947),
            (763, 0.954),
            (845, 0.99),
            (976, 0.976),
        ],
    )
    d[:] -= interp(
        y0,
        [
            (24, 2),
            (115, 4),
            (204, 0),
            (348, 0),
            (389, 0),
            (408, 2),
            (460, 30),
            (575, 38),
            (689, 26),
            (750, 31),
            (823, 33),
            (936, 35),
            (976, 34),
        ],
    )
    export(p, f)


hy(int(sys.argv[1]))
store()
