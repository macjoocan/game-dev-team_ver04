# 캐릭터 리그 도구 추가 기능: 손가락 있는 리그의 손 검사·손 포즈 키·손 가중치 옮겨오기.
# 캐릭터 v6는 손가락 뼈가 없다. 손가락 있는 캐릭터(GLB·FBX 무엇이든)를 고르면 쓸 수 있다.
# 가중치 옮겨오기는 Abdrashitov et al., "Robust Skin Weights Transfer via Weight Inpainting"(SIGGRAPH Asia 2023,
# 공식 코드 MIT: github.com/rin-23/RobustSkinWeightsTransferCode)의 두 단계(가까운 면 매칭 → 못 맞춘 곳 채우기)를
# numpy만으로 옮겼다. 논문의 cotangent 라플라시안 대신 이웃 평균(균등 가중) 라플라시안을 쓴다.
import json
import math
import re

import bpy
import numpy as np
from bpy.props import BoolProperty, EnumProperty, FloatProperty, IntProperty, PointerProperty, StringProperty
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

from . import find_rig
from .extras import mesh_adjacency, require_copy

FINGERS = ("thumb", "index", "middle", "ring", "pinky")
FINGER_RX = {f: re.compile(f, re.I) for f in FINGERS}
# 왼쪽·오른쪽: Left/Right, handL, _l, .L, l_, LJ_(술래잡기) 같은 앞·뒤 표시
SIDE_RX = {"L": re.compile(r"(left|hand_?l\b|handl|[_.\s]l\b|_l_|\.l\.|^l[a-z]?_)", re.I),
           "R": re.compile(r"(right|hand_?r\b|handr|[_.\s]r\b|_r_|\.r\.|^r[a-z]?_)", re.I)}
POSES = {  # 이름: (손가락 굽힘 비율, 엄지 굽힘 비율)
    "OPEN": ("편 손", 0.0, 0.0),
    "HALF": ("반쯤 쥠", 0.5, 0.3),
    "FIST": ("주먹", 1.0, 1.0),
    "THUMB": ("엄지 접기", 0.0, 1.0),
    "GRIP": ("손잡이 쥠", 0.75, 0.5),
}
CURL_DEG = 85.0   # 굽힘 비율 1.0일 때 마디마다 돌리는 각도(뼈 자체 축으로 굽힐 때)
# 굽힘 비율 1.0(주먹)일 때 마디별 각도. 실제 주먹처럼 뿌리를 가장 많이, 끝을 가장 적게 굽힌다.
# 마디를 똑같이 85°씩 굽히면 손끝이 손바닥을 파고들어 구겨진다(술래잡기 R1 비교, 2026-10-28).
FIST_JOINTS = (90.0, 80.0, 60.0)        # 손가락: 뿌리·가운데·끝
THUMB_JOINTS = (0.0, 50.0, 60.0)        # 엄지: 1·2·3마디 굽힘
THUMB_OPP = 45.0                        # 엄지 첫 마디를 손바닥 쪽으로 가로지르는 각도(주먹에서 검지·중지 앞을 덮게)
# 주먹에서 엄지 끝 마디를 검지·중지 가운데 마디 바깥에 얹는다. 끄면 예전처럼 엄지 끝을 손바닥 가운데 쪽으로 감는다
# (그러면 엄지가 말린 손가락 밑으로 파고든다, 술래잡기 실사 손 2026-10-30).
THUMB_OVER = True


# ---------------------------------------------------------------- 리그 읽기

def target_rig(context):
    """캐릭터를 불러왔으면 그 리그, 아니면 고른 오브젝트의 아마추어와 그 메시."""
    arm, meshes = find_rig(context)
    if arm:
        return arm, meshes
    act = o = context.active_object
    if o and o.type == 'MESH':
        o = next((md.object for md in o.modifiers if md.type == 'ARMATURE' and md.object), o.parent)
    if not (o and o.type == 'ARMATURE'):
        return None, []
    meshes = [m for m in context.scene.objects if m.type == 'MESH' and
              any(md.type == 'ARMATURE' and md.object == o for md in m.modifiers)]
    if act in meshes:   # 고른 메시를 대상으로 맨 앞에
        meshes.remove(act)
        meshes.insert(0, act)
    else:   # 뼈대를 골랐으면 손가락 뼈 그룹이 있는 메시(몸)를 앞에. 머리카락·신발이 먼저 잡히지 않게
        fingers = {b.name for b in o.data.bones if any(rx.search(b.name) for rx in FINGER_RX.values())}
        meshes.sort(key=lambda m: (-sum(1 for g in m.vertex_groups if g.name in fingers), -len(m.data.vertices)))
    return o, meshes


def side_of(name):
    for s, rx in SIDE_RX.items():
        if rx.search(name):
            return s
    return None


def finger_chains(arm):
    """{'L': {'index': [뼈 이름, 뿌리→끝], ...}, 'R': {...}}. 손가락 뼈가 없으면 빈 dict."""
    out = {}
    for b in arm.data.bones:
        f = next((f for f, rx in FINGER_RX.items() if rx.search(b.name)), None)
        s = side_of(b.name)
        if f and s:
            out.setdefault(s, {}).setdefault(f, []).append(b)
    for s in out:
        for f in out[s]:
            out[s][f] = [b.name for b in sorted(out[s][f], key=lambda b: len(b.parent_recursive))]
    return out


def hand_root(arm, chain):
    """손가락 사슬 뿌리의 부모 = 손(손바닥) 뼈."""
    p = arm.data.bones[chain[0]].parent
    return p.name if p else None


def hand_bone_set(arm, chains, side):
    names = {n for c in chains.get(side, {}).values() for n in c}
    roots = {hand_root(arm, c) for c in chains.get(side, {}).values()}
    return names | {r for r in roots if r}


# ---------------------------------------------------------------- 굽힘 방향

def rest_tip(arm, chain):
    """손가락 끝(아마추어 좌표, 기본 자세). GLB는 뼈 끝점이 없어 Blender가 임의로 정하므로(예: 길이 2m) 뼈 tail을 쓰지 않는다.
    마지막 관절에서 앞 마디 방향으로 앞 마디 길이만큼 간 점으로 본다."""
    heads = [arm.data.bones[n].head_local for n in chain]
    if len(heads) >= 2:
        d = heads[-1] - heads[-2]
        return heads[-1] + d
    b = arm.data.bones[chain[-1]]
    p = b.parent
    L = (b.head_local - p.head_local).length * 0.6 if p else 0.05
    return b.head_local + (b.tail_local - b.head_local).normalized() * L


def tip_world(arm, chain):
    """지금 자세의 손가락 끝(월드)."""
    pb = arm.pose.bones[chain[-1]]
    return arm.matrix_world @ (pb.matrix @ pb.bone.matrix_local.inverted() @ rest_tip(arm, chain))


def set_curl(arm, chain, deg, axis, sign):
    """axis: 'X'·'Z'(뼈 자체 축) 또는 월드 방향 벡터(손가락 굽힘 축). 벡터는 마디마다 뼈 기본 자세 좌표로 바꿔 돌린다."""
    for n in chain:
        pb = arm.pose.bones[n]
        if isinstance(axis, str):
            local = Vector((1, 0, 0)) if axis == 'X' else Vector((0, 0, 1))
        else:
            local = (pb.bone.matrix_local.to_3x3().inverted() @ arm.matrix_world.to_3x3().inverted() @ Vector(axis)).normalized()
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = Quaternion(local, math.radians(deg) * sign)


def joint_degs(chain, profile, amt):
    """사슬 길이에 맞춘 마디별 각도. 3마디보다 길면 앞(손바닥 뼈)은 굽히지 않는다."""
    n = len(chain)
    prof = list(profile[-n:]) if n <= len(profile) else [0.0] * (n - len(profile)) + list(profile)
    return [d * amt for d in prof]


def curl_finger(arm, f, chain, amt, dirs):
    """손가락 하나를 굽힘 비율 amt(0~1)만큼 굽힌다. dirs: curl_dirs 결과(한 손).
    축 자동(벡터)이면 마디별 각도(FIST_JOINTS·THUMB_JOINTS)와 엄지 가로지르기를 쓰고, 뼈 축(X·Z)이면 예전처럼 마디마다 같은 각도."""
    ax, sg = dirs[f]
    if isinstance(ax, str):
        set_curl(arm, chain, CURL_DEG * amt, ax, sg)
        return
    if f == "thumb" and dirs.get("_thumb_over"):
        set_thumb_over(arm, chain, dirs, [d * amt for d in dirs["_thumb_over"]])
        return
    if f == "thumb":
        amt *= dirs.get("_thumb_k", 1.0)
    prof = arm.get('crt_thumb_curl', THUMB_JOINTS) if f == "thumb" else arm.get('crt_finger_curl', FIST_JOINTS)
    mw3 = arm.matrix_world.to_3x3().inverted()
    opp = dirs.get("_opp") if f == "thumb" else None
    for k, (n, dg) in enumerate(zip(chain, joint_degs(chain, prof, amt))):
        pb = arm.pose.bones[n]
        local = (pb.bone.matrix_local.to_3x3().inverted() @ mw3 @ Vector(ax)).normalized()
        q = Quaternion(local, math.radians(dg) * sg)
        if opp and k == 0:
            o = (pb.bone.matrix_local.to_3x3().inverted() @ mw3 @ Vector(opp[0])).normalized()
            q = Quaternion(o, math.radians(arm.get('crt_thumb_opposition', THUMB_OPP) * amt) * opp[1]) @ q
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = q


PALM_FLIP_KEY = "crt_palm_flip"   # 아마추어 사용자 속성: {"L": true} 이면 그 손의 손바닥 방향을 반대로 본다


def hand_frame(arm, chains, side):
    """(손바닥 쪽 법선, 손가락 뿌리 줄 가운데) 월드 좌표.
    손바닥 쪽은 오른손·왼손이 거울상인 것으로 정한다: 손가락 방향 × (검지 뿌리 → 새끼 뿌리 반대)를 오른손은 뒤집는다.
    엄지 위치로 정하면 기본 자세에서 엄지가 손 평면에 붙어 있는 리그(술래잡기 R1 등)에서 손바닥·손등이 뒤바뀐다.
    검지·새끼가 없으면 예전처럼 엄지가 있는 쪽을 손바닥으로 본다. 그래도 틀리면 [손바닥 방향 반대로]."""
    c = chains[side]
    mw = arm.matrix_world

    def head(n):
        return mw @ arm.data.bones[n].head_local
    mid = c.get("middle") or c.get("index") or next(iter(c.values()))
    knuckles = [head(c[f][0]) for f in ("index", "middle", "ring", "pinky") if f in c] or [head(mid[0])]
    fdir = (mw @ rest_tip(arm, mid) - head(mid[0])).normalized()
    if "index" in c and "pinky" in c:
        n = fdir.cross(head(c["index"][0]) - head(c["pinky"][0])).normalized()
        if side == "R":
            n = -n
        if mw.determinant() < 0:   # 거울 배율(음수)이면 손이 뒤집혀 있다
            n = -n
    else:
        row = (knuckles[0] - knuckles[-1]) if len(knuckles) > 1 else fdir.orthogonal()
        n = fdir.cross(row).normalized()
        thumb = c.get("thumb")
        if thumb and (mw @ rest_tip(arm, thumb) - head(mid[0])).dot(n) < 0:
            n = -n
    try:
        flips = json.loads(arm.get(PALM_FLIP_KEY, "{}"))
    except (TypeError, ValueError):
        flips = {}
    if flips.get(side):
        n = -n
    return n, sum(knuckles, Vector()) / len(knuckles)


class CRT_OT_palm_flip(bpy.types.Operator):
    bl_idname = "crt_rig.palm_flip"
    bl_label = "손바닥 방향 반대로"
    bl_description = "손가락이 손등 쪽으로 꺾이면 누른다. 고른 손(양손이면 둘 다)의 손바닥 방향을 반대로 보고 다시 굽힌다"

    def execute(self, context):
        from . import hand as _h
        arm, _ = target_rig(context)
        h = context.scene.crt_hand
        if not arm:
            return {'CANCELLED'}
        try:
            flips = json.loads(arm.get(PALM_FLIP_KEY, "{}"))
        except (TypeError, ValueError):
            flips = {}
        for s in finger_chains(arm):
            if h.live_side in ("BOTH", s):
                flips[s] = not flips.get(s, False)
        arm[PALM_FLIP_KEY] = json.dumps(flips)
        _h._live.pop(arm.name, None)
        apply_live(self, context)
        self.report({'INFO'}, "손바닥 방향: " + ", ".join(f"{'왼손' if k == 'L' else '오른손'} {'반대' if v else '기본'}" for k, v in sorted(flips.items())))
        return {'FINISHED'}


def curl_dirs(context, arm, chains, side, pref='AUTO'):
    """손가락마다 굽힘 축과 방향 {손가락: (축, 부호)}.
    손가락(AUTO): 축 = 손가락 방향(관절→관절) × 손바닥 법선, 부호는 끝이 손바닥 쪽으로 나가는 쪽.
    뼈 자체 축을 믿지 않는다(GLB는 Blender가 뼈 방향을 추측해 손가락과 어긋날 수 있다).
    엄지(AUTO): 엄지는 손톱이 옆을 보도록 비틀려 있어 손가락 식이 맞지 않는다. 엄지 방향에 수직인 축 12개를
    실제로 굽혀 보고, 끝이 손바닥 가운데의 손바닥 쪽 점에 가장 가까워지는 축을 고른다(뒤로 젖히는 축은 멀어진다)."""
    c = chains[side]
    mw = arm.matrix_world
    n, center = hand_frame(arm, chains, side)
    if arm.get('crt_anatomical_curl', False):
        # Rest-space axes must not be scored against posed-world fingertips.
        # Positive rotation around direction x palm always curls into the palm.
        result = {}
        for finger, chain in c.items():
            direction = (mw @ rest_tip(arm, chain) - mw @ arm.data.bones[chain[0]].head_local).normalized()
            result[finger] = (tuple(direction.cross(n).normalized()), 1)
        result['_opp'] = (tuple(n), -1 if side == 'L' else 1)
        return result
    mid = c.get("middle") or c.get("index") or next(iter(c.values()))
    mid_len = (mw @ rest_tip(arm, mid) - mw @ arm.data.bones[mid[0]].head_local).length
    root = hand_root(arm, mid)
    wrist = mw @ arm.data.bones[root].head_local if root else center
    palm = (center + wrist) * 0.5 + n * (0.35 * mid_len)
    out = {}
    for f, chain in c.items():
        base = mw @ arm.data.bones[chain[0]].head_local
        rest_t = mw @ rest_tip(arm, chain)
        fdir = (rest_t - base).normalized()
        if pref != 'AUTO':
            cands = [(pref, 1), (pref, -1)]
        elif f == "thumb":
            u = fdir.orthogonal().normalized()
            v = fdir.cross(u).normalized()
            cands = [(tuple(u * math.cos(a) + v * math.sin(a)), 1) for a in (math.radians(k * 30) for k in range(12))]
        else:
            ax = tuple(fdir.cross(n).normalized())
            cands = [(ax, 1), (ax, -1)]
        best = None
        for ax, sg in cands:
            set_curl(arm, chain, 60.0, ax, sg)
            context.view_layer.update()
            tip = tip_world(arm, chain)
            score = -(tip - palm).length if f == "thumb" else (tip - rest_t).dot(n)
            if best is None or score > best[0]:
                best = (score, ax, sg)
        set_curl(arm, chain, 0.0, 'X', 1)
        out[f] = (best[1], best[2])
    # 엄지 가로지르기 방향: 주먹을 쥐고 엄지 끝이 검지·중지 가운데 마디 앞에 더 가까이 가는 쪽
    thumb = c.get("thumb")
    if pref == 'AUTO' and thumb and "index" in c and "middle" in c:
        fdir = (head_w(arm, mid[0]) - (mw @ arm.data.bones[root].head_local if root else center)).normalized()
        tgt_b = (c["index"][min(1, len(c["index"]) - 1)], c["middle"][min(1, len(c["middle"]) - 1)])
        best = None
        for sg in (1, -1):
            out["_opp"] = (tuple(fdir), sg)
            for f, chain in c.items():
                curl_finger(arm, f, chain, 1.0, out)
            context.view_layer.update()
            tgt = sum((mw @ arm.pose.bones[b].tail for b in tgt_b), Vector()) / 2
            dist = (tip_world(arm, thumb) - tgt).length
            if best is None or dist < best[0]:
                best = (dist, sg)
        out["_opp"] = (tuple(fdir), best[1])
        # 엄지 끝이 검지 끝에 PINCH_MIN_CM보다 가까우면(술래잡기 규칙: 집게 손 금지) 엄지를 덜 감는다
        for k in (1.0, 0.9, 0.8, 0.7, 0.6, 0.5):
            out["_thumb_k"] = k
            for f, chain in c.items():
                curl_finger(arm, f, chain, 1.0, out)
            context.view_layer.update()
            if (tip_world(arm, thumb) - tip_world(arm, c["index"])).length * 100 >= PINCH_MIN_CM + 0.3:
                break
        if THUMB_OVER and len(thumb) == 3 and "ring" in c:
            out["_palm_n"] = tuple(n)
            over = thumb_over_fist(context, arm, c, out)
            if over:
                out["_thumb_over"] = over
        for chain in c.values():
            set_curl(arm, chain, 0.0, 'X', 1)
    context.view_layer.update()
    return out


def set_thumb_over(arm, chain, dirs, deg):
    """엄지 세 마디를 (가로지르기, 손바닥 법선 둘레 돌림, 1·2·3마디 굽힘) 도로 놓는다."""
    ax, sg = dirs["thumb"]
    opp, osg = dirs["_opp"]
    mw3 = arm.matrix_world.to_3x3().inverted()
    for k, n in enumerate(chain):
        pb = arm.pose.bones[n]
        inv = pb.bone.matrix_local.to_3x3().inverted() @ mw3
        q = Quaternion((inv @ Vector(ax)).normalized(), math.radians(deg[2 + k]) * sg)
        if k == 0:
            q = (Quaternion((inv @ Vector(opp)).normalized(), math.radians(deg[0]) * osg)
                 @ Quaternion((inv @ Vector(dirs["_palm_n"])).normalized(), math.radians(deg[1])) @ q)
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = q


def _seg_dist(p1, q1, p2, q2):
    """선분 두 개 사이 최소 거리."""
    d1, d2, r = q1 - p1, q2 - p2, p1 - p2
    a, e, f, c, b = d1 @ d1, d2 @ d2, d2 @ r, d1 @ r, d1 @ d2
    den = a * e - b * b
    s = float(np.clip((b * f - c * e) / den, 0, 1)) if den > 1e-12 else 0.0
    t = (b * s + f) / e
    if t < 0:
        t, s = 0.0, float(np.clip(-c / a, 0, 1))
    elif t > 1:
        t, s = 1.0, float(np.clip((b - c) / a, 0, 1))
    return float(np.linalg.norm(p1 + d1 * s - (p2 + d2 * t)))


def thumb_over_fist(context, arm, c, dirs):
    """주먹에서 엄지 끝 마디가 검지·중지 가운데 마디 바깥(손바닥 반대 겉)에 얹히는 엄지 각도를 찾는다.
    뼈를 원기둥으로 보고, 엄지 2·3마디가 손가락·손바닥과 겹치면 벌점을 준다. 굵기는 중지 길이 비율로 잡는다.
    반환: (가로지르기, 손바닥 법선 둘레 돌림, 1·2·3마디 굽힘) 도. 시험: 술래잡기 실사 오른손에서 겹침 0, 엄지-검지 끝 9.5cm."""
    mw = arm.matrix_world
    thumb = c["thumb"]
    mods = [(md, md.show_viewport) for o in context.view_layer.objects if o.type == 'MESH'
            for md in o.modifiers if md.type == 'ARMATURE' and md.object == arm]
    for md, _ in mods:   # 찾는 동안 메시 변형 계산을 끈다(뼈만 본다)
        md.show_viewport = False
    try:
        for f, chain in c.items():
            if f != "thumb":
                curl_finger(arm, f, chain, 1.0, {**dirs, "_thumb_over": None})
        context.view_layer.update()

        def seg(n):
            pb = arm.pose.bones[n]
            return np.array(mw @ pb.head), np.array(mw @ pb.tail)
        fingers = [seg(b) for f in ("index", "middle", "ring", "pinky") if f in c for b in c[f]]
        mid = c["middle"]
        L = (mw @ rest_tip(arm, mid) - head_w(arm, mid[0])).length
        rf, rt, rp = 0.07 * L, 0.066 * L, 0.11 * L   # 실사 손에서 잰 굵기: 손가락 1.4cm·엄지 1.3cm(중지 19.8cm)
        root = hand_root(arm, mid)
        wrist = np.array(head_w(arm, root)) if root else np.array(head_w(arm, mid[0]))
        m1 = np.array(head_w(arm, mid[0]))
        palm = [(wrist * 0.4 + m1 * 0.6, m1), (np.array(head_w(arm, c["index"][0])), np.array(head_w(arm, c["pinky"][0])))]
        n = np.array(dirs["_palm_n"])
        i2, m2 = seg(c["index"][1]), seg(c["middle"][1])
        on = (i2[0] + i2[1] + m2[0] + m2[1]) / 4
        out = on - (m1 + n * 0.1 * L)
        out /= np.linalg.norm(out)
        target = on + out * (rf + rt)
        index_tip = np.array(tip_world(arm, c["index"]))

        def cost(p):
            set_thumb_over(arm, thumb, dirs, p)
            context.view_layer.update()
            t2, t3 = seg(thumb[1]), seg(thumb[2])
            pad = t3[0] * 0.4 + t3[1] * 0.6
            pen = sum(max(0.0, rf + rt - _seg_dist(*s, *g)) for s in (t2, t3) for g in fingers)
            pen += sum(max(0.0, rp + rt - _seg_dist(*s, *g)) for s in (t2, t3) for g in palm)
            pinch = max(0.0, PINCH_MIN_CM / 100 - float(np.linalg.norm(np.array(tip_world(arm, thumb)) - index_tip)))
            return float(np.linalg.norm(pad - target)) + 8 * (pen + pinch)
        LIMITS = ((0, 90), (-60, 60), (0, 100), (0, 100), (0, 100))
        best = None
        for start in ((THUMB_OPP, 0, 0, 50, 60), (60, -30, 0, 50, 50), (60, 30, 0, 50, 50), (30, -45, 15, 40, 40), (30, 45, 15, 40, 40)):
            p = list(start)
            cp = cost(p)
            for step in (16, 8, 4, 2):
                moved = True
                while moved:
                    moved = False
                    for i in range(5):
                        for dlt in (-step, step):
                            q = p.copy()
                            q[i] += dlt
                            if not LIMITS[i][0] <= q[i] <= LIMITS[i][1]:   # 마디를 뒤로 젖히지 않는다
                                continue
                            cq = cost(q)
                            if cq < cp - 1e-6:
                                p, cp, moved = q, cq, True
            if best is None or cp < best[0]:
                best = (cp, p)
        thumb_over_fist.last_cost = best[0] if best else None
        return tuple(float(x) for x in best[1]) if best else None
    finally:
        for md, vis in mods:
            md.show_viewport = vis


def head_w(arm, n):
    return arm.matrix_world @ arm.data.bones[n].head_local


def pose_hand(context, arm, chains, side, pose, dirs):
    _, fing, thumb = POSES[pose]
    for f, chain in chains[side].items():
        amt = thumb if f == "thumb" else fing
        curl_finger(arm, f, chain, amt, dirs)


class PoseScope:
    """손 뼈 자세를 잠깐 바꾸고 원래대로 돌려 놓는다(동작도 잠깐 뗀다)."""
    def __init__(self, context, arm, names):
        self.context, self.arm, self.names = context, arm, names

    def __enter__(self):
        a = self.arm
        self.act = a.animation_data.action if a.animation_data else None
        self.nla = a.animation_data.use_nla if a.animation_data else None
        self.pp = a.data.pose_position
        if self.act:
            a.animation_data.action = None
        if self.nla:
            a.animation_data.use_nla = False   # GLB를 불러오면 동작이 NLA에 쌓여 손가락 회전을 덮어쓴다
        a.data.pose_position = 'POSE'
        self.keep = {n: (a.pose.bones[n].rotation_mode, a.pose.bones[n].rotation_quaternion.copy(),
                         a.pose.bones[n].rotation_euler.copy()) for n in self.names}
        return self

    def __exit__(self, *exc):
        a = self.arm
        for n, (mode, q, e) in self.keep.items():
            pb = a.pose.bones[n]
            pb.rotation_mode = mode
            pb.rotation_quaternion = q
            pb.rotation_euler = e
        if self.act:
            a.animation_data.action = self.act
        if self.nla:
            a.animation_data.use_nla = True
        a.data.pose_position = self.pp
        self.context.view_layer.update()


# ---------------------------------------------------------------- 손 영역 지표

def dominant_index(me):
    """정점마다 가장 큰 가중치의 뼈 정점 그룹 번호(-1 = 없음). 뼈 이름이 아닌 그룹(마스크 등)은 보지 않는다."""
    arm = next((m.object for m in me.modifiers if m.type == 'ARMATURE' and m.object), None)
    bones = set(arm.data.bones.keys()) if arm else None
    ok = {g.index for g in me.vertex_groups if bones is None or g.name in bones}
    out = np.full(len(me.data.vertices), -1)
    for v in me.data.vertices:
        gs = [g for g in v.groups if g.group in ok]
        if gs:
            out[v.index] = max(gs, key=lambda g: g.weight).group
    return out


def hand_region(me, bones):
    """가장 큰 가중치가 손·손가락 뼈인 정점 번호."""
    idx = {g.index for g in me.vertex_groups if g.name in bones}
    dom = dominant_index(me)
    return np.nonzero(np.isin(dom, list(idx)))[0].astype(np.int64)


def evaluated_co(context, me):
    dg = context.evaluated_depsgraph_get()
    ev = me.evaluated_get(dg)
    md = ev.to_mesh()
    co = np.empty(len(md.vertices) * 3)
    md.vertices.foreach_get("co", co)
    ev.to_mesh_clear()
    mw = np.array(me.matrix_world)
    return co.reshape(-1, 3) @ mw[:3, :3].T + mw[:3, 3]


def region_topology(me, region):
    d = me.data
    inr = np.zeros(len(d.vertices), bool)
    inr[region] = True
    ev = np.empty(len(d.edges) * 2, np.int64)
    d.edges.foreach_get("vertices", ev)
    ev = ev.reshape(-1, 2)
    edges = ev[inr[ev[:, 0]] & inr[ev[:, 1]]]
    d.calc_loop_triangles()
    tv = np.empty(len(d.loop_triangles) * 3, np.int64)
    d.loop_triangles.foreach_get("vertices", tv)
    tv = tv.reshape(-1, 3)
    tris = tv[inr[tv].all(axis=1)]
    return edges, tris


def tri_normals(co, tris):
    n = np.cross(co[tris[:, 1]] - co[tris[:, 0]], co[tris[:, 2]] - co[tris[:, 0]])
    area = np.linalg.norm(n, axis=1) * 0.5
    return n, area


def skin_rotations(arm, bone_names):
    """뼈마다 기본 자세 → 지금 자세의 월드 회전(3×3)."""
    A = arm.matrix_world
    Ai = A.inverted()
    out = {}
    for n in bone_names:
        pb = arm.pose.bones.get(n)
        if pb:
            out[n] = np.array((A @ pb.matrix @ pb.bone.matrix_local.inverted() @ Ai).to_3x3())
    return out


def tri_weights(me, tris, names):
    """삼각형마다 세 정점 가중치의 평균 [삼각형 × 뼈]."""
    col = {n: i for i, n in enumerate(names)}
    gi = {g.index: col.get(g.name) for g in me.vertex_groups}
    used = np.unique(tris)
    W = np.zeros((len(me.data.vertices), len(names)))
    for vi in used:
        for g in me.data.vertices[vi].groups:
            c = gi.get(g.group)
            if c is not None:
                W[vi, c] += g.weight
    T = W[tris].mean(axis=1)
    s = T.sum(axis=1, keepdims=True)
    return np.divide(T, s, out=np.zeros_like(T), where=s > 0)


def seam_pairs(rest, region, tol=1e-5):
    """기본 자세에서 같은 자리(tol 안)에 있는 정점 짝. UV 경계 등에서 갈라진 정점이다."""
    from mathutils.kdtree import KDTree
    kd = KDTree(len(region))
    for i, vi in enumerate(region):
        kd.insert(rest[vi], int(vi))
    kd.balance()
    pairs = set()
    for vi in region:
        for _, j, _ in kd.find_range(rest[vi], tol):
            if j != vi:
                pairs.add((min(vi, j), max(vi, j)))
    return np.array(sorted(pairs), dtype=np.int64).reshape(-1, 2)


def measure(rest, co, edges, tris, tw=None, rots=None, seams=None):
    l0 = np.linalg.norm(rest[edges[:, 0]] - rest[edges[:, 1]], axis=1)
    l1 = np.linalg.norm(co[edges[:, 0]] - co[edges[:, 1]], axis=1)
    n0, a0 = tri_normals(rest, tris)
    n1, a1 = tri_normals(co, tris)
    if tw is not None and rots is not None:
        # 뒤집힘은 "뼈를 따라 돌았을 때 있어야 할 법선"과 비교한다. 손끝이 170° 돌아도 멀쩡한 면은 세지 않는다
        R = np.einsum("tb,bij->tij", tw, rots)
        n0 = np.einsum("tij,tj->ti", R, n0)
    ok = a0 > 1e-12
    ratio = a1[ok] / a0[ok]
    flipped = int(((n0[ok] * n1[ok]).sum(axis=1) < 0).sum())
    return {
        "stretch_mm": round(float(np.clip(l1 - l0, 0, None).max() * 1000) if len(edges) else 0.0, 2),
        "squash_min": round(float(ratio.min()) if len(ratio) else 1.0, 3),       # 가장 찌그러진 삼각형 면적 비율
        "squashed": int((ratio < 0.25).sum()),                                  # 면적이 1/4 아래로 줄어든 삼각형
        "flipped": flipped,                                                     # 뼈 회전을 빼고도 앞뒤가 뒤집힌 삼각형(접혀 파고듦)
        # 같은 자리였던 갈라진 정점끼리 벌어진 최대 거리(찢어짐). 간선 늘어남으로는 안 잡힌다
        "seam_gap_mm": round(float(np.linalg.norm(co[seams[:, 0]] - co[seams[:, 1]], axis=1).max() * 1000)
                             if seams is not None and len(seams) else 0.0, 2),
    }


class Contact:
    """손가락끼리 · 손가락과 손바닥이 파고든 깊이와 손 부피 변화(2026-10-30 추가).
    파고듦: 손가락 2 · 3마디 정점이 다른 부위(다른 손가락 · 손바닥) 표면 안쪽에 있는 깊이. 12mm 안에서 가장 가까운 표면이
    정점과 마주 볼 때(법선 내적 < -0.3)만 센다. 그냥 가장 가까운 면의 방향만 보면 오목한 곳에서 15~30mm 가짜 값이 나왔다.
    편 손에서 이미 겹친 만큼은 뺀다. 부위 경계에 걸친 삼각형은 뺀다."""

    def __init__(self, me, arm, chains, side):
        me.data.calc_loop_triangles()
        self.tris = np.array([t.vertices[:] for t in me.data.loop_triangles], np.int64)
        part_of = {n: f for f, c in chains[side].items() for n in c}
        seg_of = {n: k for c in chains[side].values() for k, n in enumerate(c)}
        names = [g.name for g in me.vertex_groups]
        part, seg = [], []
        for v in me.data.vertices:
            g = max(v.groups, key=lambda x: x.weight, default=None)
            n = names[g.group] if g is not None and g.group < len(names) else ""
            part.append(part_of.get(n, "palm"))
            seg.append(seg_of.get(n, -1))
        self.part, seg = np.array(part), np.array(seg)
        tp = self.part[self.tris]
        self.tri_part = tp[:, 0]
        self.tri_mixed = (tp[:, 1] != tp[:, 0]) | (tp[:, 2] != tp[:, 0])
        n_seg = {f: len(c) for f, c in chains[side].items()}
        self.probe = np.array([i for i in range(len(seg)) if self.part[i] != "palm" and seg[i] >= n_seg[self.part[i]] - 2], np.int64)
        self.base = None

    def normals(self, co):
        v0, v1, v2 = co[self.tris[:, 0]], co[self.tris[:, 1]], co[self.tris[:, 2]]
        fn = np.cross(v1 - v0, v2 - v0)
        n = np.zeros_like(co)
        for k in range(3):
            np.add.at(n, self.tris[:, k], fn)
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)

    def depth(self, co):
        d = np.zeros(len(co))
        vn = self.normals(co)
        for f in set(self.part[self.probe]):
            other = self.tris[(self.tri_part != f) & ~self.tri_mixed]
            if not len(other):
                continue
            bvh = BVHTree.FromPolygons([tuple(p) for p in co], [tuple(t) for t in other], all_triangles=True)
            for vi in self.probe[self.part[self.probe] == f]:
                p = Vector(co[vi])
                loc, nrm, _, dist = bvh.find_nearest(p, 0.012)
                if loc is not None and (p - loc).dot(nrm) < 0 and float(np.dot(vn[vi], np.array(nrm))) < -0.3:
                    d[vi] = dist
        return d

    def volume(self, co):
        v0, v1, v2 = co[self.tris[:, 0]], co[self.tris[:, 1]], co[self.tris[:, 2]]
        return float(np.einsum("ij,ij->i", v0, np.cross(v1, v2)).sum() / 6)

    def measure(self, co, scale_mm):
        if self.base is None:
            self.base = (self.depth(co), self.volume(co))
        pen = np.maximum(self.depth(co) - self.base[0], 0)
        return {"pen_mm": round(float(pen.max()) * scale_mm, 2),
                "pen_verts": int((pen * scale_mm > 1.0).sum()),
                "volume_pct": round((self.volume(co) - self.base[1]) / max(abs(self.base[1]), 1e-12) * 100, 2)}


def run_hand_test(context, arm, meshes, side, axis, poses=("OPEN", "HALF", "FIST", "THUMB")):
    chains = finger_chains(arm)
    if side not in chains:
        return None
    bones = hand_bone_set(arm, chains, side)
    me = meshes[0]
    region = hand_region(me, bones)
    if not len(region):
        return {"error": "손 뼈에 붙은 정점이 없습니다"}
    edges, tris = region_topology(me, region)
    names = [n for c in chains[side].values() for n in c]
    out = {"side": side, "verts": int(len(region)), "poses": {}}
    with PoseScope(context, arm, names):
        # 기준 = 손가락을 모두 0°로 편 자세(불러온 파일에 남은 손가락 회전은 기준에서 뺀다)
        for n in names:
            arm.pose.bones[n].rotation_mode = 'QUATERNION'
            arm.pose.bones[n].rotation_quaternion = Quaternion()
        context.view_layer.update()
        rest = evaluated_co(context, me)
        contact = Contact(me, arm, chains, side)
        scale_mm = me.matrix_world.to_scale().x * 1000
        contact.measure(rest, scale_mm)
        seams = seam_pairs(rest, region, 1e-6 + 1e-4 * float(np.linalg.norm(rest[region].max(axis=0) - rest[region].min(axis=0))))
        out["seam_pairs"] = int(len(seams))
        dirs = curl_dirs(context, arm, chains, side, axis)
        out["dirs"] = dirs
        bnames = [b.name for b in arm.data.bones]
        tw = tri_weights(me, tris, bnames)
        # 기준(편 손) 순간의 뼈 회전. 팔 등이 이미 돌아가 있어도 기준에서 얼마나 더 돌았는지만 본다
        r0 = skin_rotations(arm, bnames)
        inv0 = np.array([np.linalg.inv(r0.get(n, np.eye(3))) for n in bnames])
        for p in poses:
            pose_hand(context, arm, chains, side, p, dirs)
            context.view_layer.update()
            rots = skin_rotations(arm, bnames)
            rots = np.array([rots.get(n, np.eye(3)) for n in bnames]) @ inv0
            co = evaluated_co(context, me)
            out["poses"][p] = measure(rest, co, edges, tris, tw, rots, seams)
            out["poses"][p].update(contact.measure(co, scale_mm))
    return out


# ---------------------------------------------------------------- 손 포즈 키

def key_hand_pose(context, arm, side, pose, amount, axis):
    chains = finger_chains(arm)
    names = [n for c in chains[side].values() for n in c]
    with PoseScope(context, arm, names):
        dirs = curl_dirs(context, arm, chains, side, axis)
    _, fing, thumb = POSES[pose]
    f = context.scene.frame_current
    for fname, chain in chains[side].items():
        curl_finger(arm, fname, chain, (thumb if fname == "thumb" else fing) * amount, dirs)
        for n in chain:
            arm.pose.bones[n].keyframe_insert("rotation_quaternion", frame=f, group=n)
    return len(names)


# ---------------------------------------------------------------- 가중치 옮겨오기 (Robust Skin Weights Transfer 방식)

def weight_matrix(me, names):
    col = {n: i for i, n in enumerate(names)}
    gi = {g.index: col.get(g.name) for g in me.vertex_groups}
    W = np.zeros((len(me.data.vertices), len(names)))
    for v in me.data.vertices:
        for g in v.groups:
            c = gi.get(g.group)
            if c is not None:
                W[v.index, c] = g.weight
    return W


def world_mesh(o):
    mw = o.matrix_world
    co = [mw @ v.co for v in o.data.vertices]
    nm = mw.to_3x3().inverted().transposed()
    o.data.calc_loop_triangles()
    tris = [tuple(t.vertices) for t in o.data.loop_triangles]
    vn = [(nm @ v.normal).normalized() for v in o.data.vertices]
    return co, tris, vn


def transfer_weights(src, dst, region, names, dist_ratio=0.05, angle_deg=30.0, iters=3000):
    """1) dst 정점마다 src의 가장 가까운 면을 찾아, 거리·법선 각도가 기준 안이면 그 면의 가중치를 무게중심 비율로 가져온다.
       2) 기준 밖(못 맞춘) 정점은 맞춘 정점과 영역 밖 정점을 경계로 두고 이웃 평균(라플라스 방정식)으로 채운다."""
    sco, stris, _ = world_mesh(src)
    dco, _, dvn = world_mesh(dst)
    bvh = BVHTree.FromPolygons(sco, stris, all_triangles=True)
    sw = weight_matrix(src, names)
    W = weight_matrix(dst, names)
    # 거리 기준은 몸 전체가 아니라 손 영역 크기에 비례한다(몸 전체 5%면 손목이 손가락 면에 붙는다)
    rc = np.array([dco[i] for i in region])
    max_d = dist_ratio * float(np.linalg.norm(rc.max(axis=0) - rc.min(axis=0)))
    cos_lim = math.cos(math.radians(angle_deg))
    matched = np.zeros(len(dco), bool)
    for vi in region:
        hit = bvh.find_nearest(dco[vi], max_d)
        if hit[0] is None:
            continue
        loc, nrm, fi, dist = hit
        if abs(nrm.dot(dvn[vi])) < cos_lim:   # 논문처럼 뒤집힌 법선도 허용(절댓값)
            continue
        a, b, c = (sco[i] for i in stris[fi])
        # 무게중심 좌표
        v0, v1, v2 = b - a, c - a, loc - a
        d00, d01, d11, d20, d21 = v0.dot(v0), v0.dot(v1), v1.dot(v1), v2.dot(v0), v2.dot(v1)
        den = d00 * d11 - d01 * d01
        if abs(den) < 1e-18:
            continue
        bv = (d11 * d20 - d01 * d21) / den
        bw = (d00 * d21 - d01 * d20) / den
        bu = 1.0 - bv - bw
        i0, i1, i2 = stris[fi]
        W[vi] = bu * sw[i0] + bv * sw[i1] + bw * sw[i2]
        matched[vi] = True
    unknown = np.zeros(len(dco), bool)
    unknown[region] = True
    unknown &= ~matched
    if unknown.any():
        # 야코비 반복: 못 맞춘 정점 = 이웃 평균(라플라스 방정식). 맞춘 정점과 영역 밖 정점은 경계로 고정한다
        d = dst.data
        ev = np.empty(len(d.edges) * 2, np.int64)
        d.edges.foreach_get("vertices", ev)
        ev = ev.reshape(-1, 2)
        ev = np.concatenate([ev, ev[:, ::-1]])
        ev = ev[unknown[ev[:, 0]]]                 # 못 맞춘 정점으로 들어오는 이웃만
        ui = np.nonzero(unknown)[0]
        deg = np.bincount(ev[:, 0], minlength=len(dco))[ui].astype(float)
        live = ui[deg > 0]
        cols = np.nonzero(W[np.unique(ev[:, 1])].any(axis=0) | W[ui].any(axis=0))[0]   # 근처에서 쓰는 뼈만
        sub = W[:, cols]
        pos = np.full(len(dco), -1)
        pos[live] = np.arange(len(live))
        rows = pos[ev[:, 0]]
        keep = rows >= 0
        rows, nbr = rows[keep], ev[keep, 1]
        cnt = np.bincount(rows, minlength=len(live)).astype(float)[:, None]
        for _ in range(iters):
            acc = np.zeros((len(live), len(cols)))
            np.add.at(acc, rows, sub[nbr])
            new = acc / cnt
            change = float(np.abs(new - sub[live]).max()) if len(live) else 0.0
            sub[live] = new
            if change < 1e-6:
                break
        W[:, cols] = sub
    # 같은 자리에 갈라진 정점(UV 경계 등)은 같은 가중치를 갖게 평균한다. 다르면 동작할 때 이음매가 벌어진다
    rest = np.array([v.co[:] for v in dst.data.vertices])
    size = float(np.linalg.norm(rest[region].max(axis=0) - rest[region].min(axis=0)))
    pairs = seam_pairs(rest, np.asarray(region), 1e-6 + 1e-4 * size)
    if len(pairs):
        parent = {}

        def root(i):
            while parent.get(i, i) != i:
                i = parent[i]
            return i
        for a, b in pairs:
            ra, rb = root(int(a)), root(int(b))
            if ra != rb:
                parent[rb] = ra
        groups = {}
        for i in {int(x) for x in pairs.ravel()}:
            groups.setdefault(root(i), []).append(i)
        for g in groups.values():
            W[g] = W[g].mean(axis=0)
    return W, int(matched[region].sum()), int(unknown.sum())


# ---------------------------------------------------------------- Delta Mush를 가중치로 굽기
# Delta Mush(Mancewicz et al. 2014, Blender Corrective Smooth)는 접힘·찌그러짐을 크게 줄이지만 Unity에는 없다.
# 여러 손 자세에서 Delta Mush 결과를 기록하고, 일반 가중치(LBS)로 그 모양을 가장 가깝게 따라가도록 정점마다 다시 푼다.
# Smooth Skinning Decomposition(Le & Deng 2012)의 가중치 단계와 같은 방식이다(뼈는 그대로, 가중치만).

BAKE_POSES = ((0.25, 0.0), (0.5, 0.3), (0.75, 0.5), (1.0, 1.0), (0.0, 1.0), (1.0, 0.0), (0.5, 1.0))


def nnls(A, b, iters=200):
    """Lawson–Hanson 비음수 최소제곱. 작은 문제(열 ≤ 8)용."""
    m, n = A.shape
    x = np.zeros(n)
    P = np.zeros(n, bool)
    w = A.T @ (b - A @ x)
    for _ in range(iters):
        if P.all() or w[~P].max(initial=-1) <= 1e-10:
            break
        j = int(np.argmax(np.where(P, -np.inf, w)))
        P[j] = True
        while True:
            z = np.zeros(n)
            z[P] = np.linalg.lstsq(A[:, P], b, rcond=None)[0]
            if (z[P] > 0).all():
                x = z
                break
            neg = P & (z <= 0)
            alpha = np.min(x[neg] / np.maximum(x[neg] - z[neg], 1e-18))
            x = x + alpha * (z - x)
            P &= x > 1e-12
        w = A.T @ (b - A @ x)
    return x


def local_mesh_co(context, me):
    dg = context.evaluated_depsgraph_get()
    ev = me.evaluated_get(dg)
    md = ev.to_mesh()
    co = np.empty(len(md.vertices) * 3)
    md.vertices.foreach_get("co", co)
    ev.to_mesh_clear()
    return co.reshape(-1, 3)


def skin_mats(arm, me, names):
    """뼈마다 메시 로컬 좌표에서의 기본 자세 → 지금 자세 4×4 행렬."""
    A, Mi, M = arm.matrix_world, me.matrix_world.inverted(), me.matrix_world
    Ai = A.inverted()
    return np.array([np.array(Mi @ A @ arm.pose.bones[n].matrix @ arm.pose.bones[n].bone.matrix_local.inverted() @ Ai @ M)
                     for n in names])


def bake_mush_weights(context, arm, me, sides, iterations=10, keep=0.05, limit=4):
    """돌려주는 값: (바꾼 정점 수, 굽기 전·후 Delta Mush와의 평균 차이 mm)."""
    chains = finger_chains(arm)
    bones = set()
    for s in sides:
        bones |= hand_bone_set(arm, chains, s)
    core = set(hand_region(me, bones).tolist())
    adj = [[] for _ in me.data.vertices]
    for e in me.data.edges:
        a, b = e.vertices
        adj[a].append(b)
        adj[b].append(a)
    ring1 = {j for i in core for j in adj[i]} - core
    ring2 = {j for i in ring1 for j in adj[i]} - core - ring1
    region = np.array(sorted(core | ring1 | ring2), np.int64)
    # 손 영역은 1, 바깥 두 겹은 0.66·0.33으로 줄여 경계가 튀지 않게 한다
    vg = me.vertex_groups.new(name="_crt_mush")
    vg.add(sorted(core), 1.0, 'REPLACE')
    vg.add(sorted(ring1), 0.66, 'REPLACE')
    vg.add(sorted(ring2), 0.33, 'REPLACE')
    cs = me.modifiers.new("_crt_mush", 'CORRECTIVE_SMOOTH')
    cs.rest_source, cs.smooth_type, cs.vertex_group, cs.iterations = 'ORCO', 'LENGTH_WEIGHTED', vg.name, iterations
    names = [b.name for b in arm.data.bones]
    bidx = {n: i for i, n in enumerate(names)}
    gname = {g.index: g.name for g in me.vertex_groups}
    rest = np.array([v.co[:] for v in me.data.vertices])
    finger_names = [n for s in sides for c in chains[s].values() for n in c]
    targets, mats = [], []
    try:
        with PoseScope(context, arm, finger_names):
            dirs = {s: curl_dirs(context, arm, chains, s, 'AUTO') for s in sides}
            for fing, th in BAKE_POSES:
                for s in sides:
                    for f, chain in chains[s].items():
                        curl_finger(arm, f, chain, th if f == "thumb" else fing, dirs[s])
                context.view_layer.update()
                targets.append(local_mesh_co(context, me)[region])
                mats.append(skin_mats(arm, me, names))
    finally:
        me.modifiers.remove(cs)
        me.vertex_groups.remove(vg)
    targets = np.array(targets)            # [자세, 정점, 3]
    mats = np.array(mats)                  # [자세, 뼈, 4, 4]
    W0 = np.zeros((len(region), len(names)))
    for row, vi in enumerate(region):
        for g in me.data.vertices[vi].groups:
            n = gname.get(g.group)
            if n in bidx:
                W0[row, bidx[n]] = g.weight
    W0 /= np.maximum(W0.sum(axis=1, keepdims=True), 1e-12)
    pos = {int(vi): r for r, vi in enumerate(region)}
    out = W0.copy()
    err0 = err1 = 0.0
    hom = np.c_[rest[region], np.ones(len(region))]
    for r, vi in enumerate(region):
        # 후보 뼈: 이 정점과 이웃 정점이 쓰는 뼈(손·손가락 뼈 포함)
        cand = set(np.nonzero(W0[r])[0].tolist())
        for j in adj[vi]:
            if j in pos:
                cand |= set(np.nonzero(W0[pos[j]])[0].tolist())
        cand = sorted(cand, key=lambda c: -W0[r, c] - sum(W0[pos[j], c] for j in adj[vi] if j in pos))[:8]
        if not cand:
            continue
        A = np.concatenate([(mats[:, c] @ hom[r])[:, :3].reshape(-1, 1) for c in cand], axis=1)   # [자세×3, 후보]
        y = targets[:, r].reshape(-1)
        scale = float(np.abs(A).max()) or 1.0
        lam = keep * scale        # 원래 가중치 쪽으로 약하게 붙잡는다
        big = 10.0 * scale        # 합 = 1
        A2 = np.vstack([A, lam * np.eye(len(cand)), big * np.ones((1, len(cand)))])
        b2 = np.concatenate([y, lam * W0[r, cand], [big]])
        x = nnls(A2, b2)
        if limit and (x > 0).sum() > limit:
            x[np.argsort(x)[:-limit]] = 0
        if x.sum() <= 0:
            continue
        x /= x.sum()
        err0 += float(np.linalg.norm(A @ W0[r, cand] - y))
        err1 += float(np.linalg.norm(A @ x - y))
        out[r] = 0
        out[r, cand] = x
    full = np.zeros((len(me.data.vertices), len(names)))
    full[region] = out
    write_weights(me, full, names, region, limit)
    scale_mm = me.matrix_world.to_scale().x * 1000 / max(1, len(region)) / np.sqrt(len(BAKE_POSES))
    return int(len(region)), round(err0 * scale_mm, 3), round(err1 * scale_mm, 3)


# ---------------------------------------------------------------- 동작 손 검사 (집게 손·벌림)
# 엄지 끝과 검지 끝이 맞닿거나 가까이 마주 보는 손(집게 손)은 쓰지 않는 팀이 있다(예: 술래잡기 2.5cm 기준).
# 동작마다 모든 프레임에서 손끝 거리를 뼈 위치로 잰다. 손끝 = 마지막 관절에서 앞 마디만큼 더 간 점(rest_tip).

PINCH_MIN_CM = 2.5


def scan_actions(context, arm, actions):
    """[{action, side, pinch_cm, pinch_frame, spread_cm}] 동작·손마다."""
    chains = finger_chains(arm)
    scene = context.scene
    ad = arm.animation_data or arm.animation_data_create()
    keep = (scene.frame_current, ad.action, ad.use_nla, arm.data.pose_position)
    unit = arm.matrix_world.to_scale().x  # 아마추어 배율은 tip_world에 이미 들어 있다(월드 m)
    rows = []
    try:
        ad.use_nla = False
        arm.data.pose_position = 'POSE'
        for act in actions:
            from . import assign_action
            assign_action(arm, act)
            f0, f1 = int(math.floor(act.frame_range[0])), int(math.ceil(act.frame_range[1]))
            best = {s: [1e9, f0, 0.0] for s in chains}
            for f in range(f0, f1 + 1):
                scene.frame_set(f)
                for s, c in chains.items():
                    if "thumb" in c and "index" in c:
                        d = (tip_world(arm, c["thumb"]) - tip_world(arm, c["index"])).length * 100
                        if d < best[s][0]:
                            best[s][0], best[s][1] = d, f
                    if "index" in c and "pinky" in c:
                        best[s][2] = max(best[s][2], (tip_world(arm, c["index"]) - tip_world(arm, c["pinky"])).length * 100)
            for s, (d, fr, sp) in best.items():
                rows.append({"action": act.name, "side": s, "pinch_cm": round(d, 1) if d < 1e8 else None,
                             "pinch_frame": fr, "spread_cm": round(sp, 1)})
    finally:
        scene.frame_set(keep[0])
        ad.action = keep[1]
        ad.use_nla = keep[2]
        arm.data.pose_position = keep[3]
    return rows


class CRT_OT_hand_scan(bpy.types.Operator):
    bl_idname = "crt_rig.hand_scan"
    bl_label = "동작 손 검사"
    bl_description = ("모든 동작의 모든 프레임에서 손마다 엄지·검지 끝 최소 거리(집게 손)와 손을 가장 폈을 때 검지~새끼 끝 거리를 잰다. "
                      "기준보다 가까우면 경고")

    def execute(self, context):
        arm, _ = target_rig(context)
        h = context.scene.crt_hand
        if not arm or not finger_chains(arm):
            self.report({'ERROR'}, "손가락 있는 캐릭터를 고르세요")
            return {'CANCELLED'}
        names = {b.name for b in arm.data.bones}

        def fits(a):   # 이 리그 뼈를 움직이는 동작만
            paths = {fc.data_path.split('"')[1] for fc in _fcurves(a) if fc.data_path.startswith("pose.bones")}
            return paths and paths <= names | {""} and paths & names
        acts = [a for a in bpy.data.actions if fits(a)]
        rows = scan_actions(context, arm, acts)
        h.scan_result = json.dumps(rows, ensure_ascii=False)
        bad = [r for r in rows if r["pinch_cm"] is not None and r["pinch_cm"] < h.pinch_min]
        self.report({'WARNING'} if bad else {'INFO'}, f"동작 {len(acts)}개 · 집게 손 의심 {len(bad)}건")
        return {'FINISHED'}


def _fcurves(act):
    from .extras import action_fcurves
    return list(action_fcurves(act))


def fist_score(context, arm, me, side, axis):
    r = run_hand_test(context, arm, [me], side, axis, poses=("HALF", "FIST"))
    return r["poses"] if r and "poses" in r else None


def write_weights(me, W, names, region, limit=4):
    for n in names:
        if n not in me.vertex_groups:
            me.vertex_groups.new(name=n)
    groups = [me.vertex_groups[n] for n in names]
    allidx = list(range(len(names)))
    for vi in region:
        w = np.clip(W[vi], 0, None)
        keep = np.argsort(w)[::-1][:limit]
        s = w[keep].sum()
        for j in allidx:
            groups[j].remove([int(vi)])
        if s <= 0:
            continue
        for j in keep:
            if w[j] > 0:
                groups[j].add([int(vi)], float(w[j] / s), 'REPLACE')


# ---------------------------------------------------------------- 손 움직여 보며 고치기 (슬라이더)
# 손가락마다 0~100% 슬라이더로 바로 굽혀 보고, 늘어난 곳 색을 같이 보며, 그 자세 그대로 가중치를 칠한다.

LIVE_FINGERS = ("index", "middle", "ring", "pinky", "thumb")
LIVE_PRESETS = {  # 이름: (검지, 중지, 약지, 새끼, 엄지) %
    "OPEN": ("편 손", (0, 0, 0, 0, 0)), "HALF": ("반쯤", (50, 50, 50, 50, 30)), "GRIP": ("손잡이", (75, 75, 75, 75, 50)),
    "FIST": ("주먹", (100, 100, 100, 100, 100)), "THUMB": ("엄지", (0, 0, 0, 0, 100)),
}
_live = {}   # 아마추어 이름 -> {"dirs": {손: 굽힘 방향}, "rest": {메시 이름: 기본 자세 좌표}}


def live_sides(h, chains):
    return [s for s in chains if h.live_side in ("BOTH", s)]


def live_state(context, arm):
    st = _live.get(arm.name)
    if st is None:
        chains = finger_chains(arm)
        for c in chains.values():
            for ch in c.values():
                for n in ch:
                    arm.pose.bones[n].rotation_mode = 'QUATERNION'
                    arm.pose.bones[n].rotation_quaternion = Quaternion()
        context.view_layer.update()
        st = _live[arm.name] = {"dirs": {s: curl_dirs(context, arm, chains, s, 'AUTO') for s in chains}, "rest": {}}
    return st


def live_heat(context, arm, me):
    """지금 자세에서 간선이 기본 자세보다 몇 배 늘었는지 정점 색으로(초록, 노랑, 빨강)."""
    from .extras import set_heat_view, write_heat
    st = live_state(context, arm)
    d = me.data
    ev = np.empty(len(d.edges) * 2, np.int64)
    d.edges.foreach_get("vertices", ev)
    ev = ev.reshape(-1, 2)
    if me.name not in st["rest"]:
        keep = arm.data.pose_position
        arm.data.pose_position = 'REST'
        context.view_layer.update()
        st["rest"][me.name] = local_mesh_co(context, me)
        arm.data.pose_position = keep
        context.view_layer.update()
    rest = st["rest"][me.name]
    co = local_mesh_co(context, me)
    if len(co) != len(rest) or len(rest) != len(d.vertices):
        return
    l0 = np.linalg.norm(rest[ev[:, 0]] - rest[ev[:, 1]], axis=1)
    l1 = np.linalg.norm(co[ev[:, 0]] - co[ev[:, 1]], axis=1)
    den = np.maximum(l0, 0.5 * float(np.median(l0)))
    r = 1.0 + (l1 - l0) / den
    vmax = np.ones(len(d.vertices))
    np.maximum.at(vmax, ev[:, 0], r)
    np.maximum.at(vmax, ev[:, 1], r)
    write_heat(me, vmax)
    set_heat_view(context, True)


def apply_live(self, context):
    h = context.scene.crt_hand
    if not h.live_on:
        return
    arm, meshes = target_rig(context)
    if not arm:
        return
    chains = finger_chains(arm)
    st = live_state(context, arm)
    for s in live_sides(h, chains):
        for f, chain in chains[s].items():
            curl_finger(arm, f, chain, getattr(h, "c_" + f, 0) / 100.0, st["dirs"][s])
    context.view_layer.update()
    if h.live_heat and meshes:
        live_heat(context, arm, meshes[0])


def live_toggle(self, context):
    h = context.scene.crt_hand
    arm, meshes = target_rig(context)
    if not arm:
        return
    ad = arm.animation_data or arm.animation_data_create()
    chains = finger_chains(arm)
    names = [n for c in chains.values() for ch in c.values() for n in ch]
    if h.live_on:
        if ad.action:
            h.held_action = ad.action.name
            ad.action = None
        arm["crt_live_nla"] = bool(ad.use_nla)
        ad.use_nla = False
        arm.data.pose_position = 'POSE'
        _live.pop(arm.name, None)
        apply_live(self, context)
    else:
        for n in names:
            arm.pose.bones[n].rotation_mode = 'QUATERNION'
            arm.pose.bones[n].rotation_quaternion = Quaternion()
        act = bpy.data.actions.get(h.held_action)
        if act:
            from . import assign_action
            assign_action(arm, act)
        h.held_action = ""
        ad.use_nla = bool(arm.get("crt_live_nla", ad.use_nla))
        if h.live_heat:
            h.live_heat = False
        context.view_layer.update()


def heat_toggle(self, context):
    if self.live_heat:
        apply_live(self, context)
    else:
        from .extras import set_heat_view
        set_heat_view(context, False)


class CRT_OT_live_preset(bpy.types.Operator):
    bl_idname = "crt_rig.hand_live_preset"
    bl_label = "손 자세"
    bl_description = "슬라이더를 이 자세 값으로 맞춘다(키는 넣지 않는다)"
    preset: StringProperty()

    def execute(self, context):
        h = context.scene.crt_hand
        if not h.live_on:
            h.live_on = True
        for f, v in zip(LIVE_FINGERS, LIVE_PRESETS[self.preset][1]):
            setattr(h, "c_" + f, v)
        apply_live(self, context)
        return {'FINISHED'}


class CRT_OT_hand_paint(bpy.types.Operator):
    bl_idname = "crt_rig.hand_paint"
    bl_label = "이 자세로 가중치 칠하기"
    bl_description = ("손을 지금 슬라이더 자세로 둔 채 가중치 칠하기 모드로 연다. 칠하는 대로 변형이 바로 보인다. "
                      "Ctrl+클릭으로 손가락 뼈를 고르면 그 뼈의 가중치를 칠한다. 슬라이더는 칠하는 중에도 움직일 수 있다")

    def execute(self, context):
        arm, meshes = target_rig(context)
        h = context.scene.crt_hand
        if not (arm and meshes):
            self.report({'ERROR'}, "손가락 있는 캐릭터를 고르세요")
            return {'CANCELLED'}
        if context.mode != 'OBJECT':
            bpy.ops.object.mode_set(mode='OBJECT')
        if not h.live_on:
            h.live_on = True
        if h.live_heat:
            h.live_heat = False
        me = meshes[0]
        for o in context.view_layer.objects:
            o.select_set(o in (arm, me))
        context.view_layer.objects.active = me
        bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
        context.tool_settings.use_auto_normalize = True
        context.tool_settings.vertex_group_user = 'ACTIVE'   # 가중치 없는 곳을 검정으로
        chains = finger_chains(arm)
        s = "R" if h.live_side in ("BOTH", "R") and "R" in chains else next(iter(chains))
        first = chains[s].get("index", next(iter(chains[s].values())))[0]
        if first in me.vertex_groups:
            me.vertex_groups.active_index = me.vertex_groups[first].index
        self.report({'INFO'}, "Ctrl+클릭으로 뼈 고르기, 문질러 칠하기. 끝나면 [손 검사 자세 재기]")
        return {'FINISHED'}


# ---------------------------------------------------------------- 손 뼈 위치 고치기
# 손가락 관절(뼈 머리) 자리를 옮긴다. 메시는 그대로 두고 손가락이 도는 중심만 바뀐다.
# 처음 위치는 아마추어에 기억해 두고(HAND_REST_KEY) 언제든 되돌린다.

HAND_REST_KEY = "crt_hand_rest"


def hand_bone_names(arm, side=None):
    chains = finger_chains(arm)
    out = []
    for s in chains:
        if side in (None, "BOTH", s):
            out += sorted(hand_bone_set(arm, chains, s))
    return out


def hand_rest(arm):
    if HAND_REST_KEY not in arm:
        arm[HAND_REST_KEY] = json.dumps({b.name: [list(b.head_local), list(b.tail_local)] for b in arm.data.bones
                                         if b.name in hand_bone_names(arm)})
    return json.loads(arm[HAND_REST_KEY])


def moved_hand_bones(arm):
    """[(이름, 머리 이동 mm)] 처음 위치보다 0.1mm 넘게 옮긴 손 뼈."""
    if HAND_REST_KEY not in arm:
        return []
    snap = json.loads(arm[HAND_REST_KEY])
    to_mm = arm.matrix_world.to_scale().x * 1000.0
    out = []
    if arm.mode == 'EDIT':
        cur = {b.name: Vector(b.head) for b in arm.data.edit_bones}
    else:
        cur = {b.name: b.head_local.copy() for b in arm.data.bones}
    for n, (h, _) in snap.items():
        if n in cur:
            d = (cur[n] - Vector(h)).length * to_mm
            if d > 0.1:
                out.append((n, d))
    return sorted(out, key=lambda x: -x[1])


def mirror_pairs(arm):
    """{뼈 이름: 반대쪽 뼈 이름} 손가락 이름과 마디 순서로 짝짓는다(LJ_/RJ_처럼 Blender 대칭이 모르는 이름도 된다)."""
    chains = finger_chains(arm)
    out = {}
    if not ("L" in chains and "R" in chains):
        return out
    for f in chains["L"]:
        if f in chains["R"]:
            for a, b in zip(chains["L"][f], chains["R"][f]):
                out[a], out[b] = b, a
    for f in chains["L"]:
        if f in chains["R"]:
            ra, rb = hand_root(arm, chains["L"][f]), hand_root(arm, chains["R"][f])
            if ra and rb:
                out[ra], out[rb] = rb, ra
            break
    return out


def apply_hand_mirror(arm, side_edited):
    """편집 모드에서: 고친 쪽 손 뼈가 처음 위치에서 옮겨진 만큼, 반대쪽 짝을 X를 뒤집어 같은 만큼 옮긴다."""
    snap = json.loads(arm[HAND_REST_KEY])
    pairs = mirror_pairs(arm)
    eb = arm.data.edit_bones
    n = 0
    for a, b in pairs.items():
        if side_of(a) != side_edited or a not in snap or b not in snap or a not in eb or b not in eb:
            continue
        dh = Vector(eb[a].head) - Vector(snap[a][0])
        dt = Vector(eb[a].tail) - Vector(snap[a][1])
        if dh.length < 1e-9 and dt.length < 1e-9:
            continue
        from .general import mirror_axis, reflected
        axis = mirror_axis(arm)
        eb[b].head = Vector(snap[b][0]) + reflected(dh, axis)
        eb[b].tail = Vector(snap[b][1]) + reflected(dt, axis)
        n += 1
    return n


class CRT_OT_hand_bones_edit(bpy.types.Operator):
    bl_idname = "crt_rig.hand_bones_edit"
    bl_label = "손 뼈 편집 시작"
    bl_description = ("고른 손의 손가락 뼈만 고른 채 편집 모드로 들어간다. 관절(뼈 머리)을 끌어 옮기면 손가락이 도는 중심이 바뀐다. "
                      "메시는 움직이지 않는다")

    def execute(self, context):
        arm, meshes = target_rig(context)
        h = context.scene.crt_hand
        if not arm or not finger_chains(arm):
            self.report({'ERROR'}, "손가락 있는 캐릭터를 고르세요")
            return {'CANCELLED'}
        if context.mode != 'OBJECT':
            bpy.ops.object.mode_set(mode='OBJECT')
        hand_rest(arm)
        if h.live_heat:
            h.live_heat = False
        names = set(hand_bone_names(arm, h.live_side))
        for o in context.view_layer.objects:
            o.select_set(o == arm)
        context.view_layer.objects.active = arm
        arm.hide_set(False)
        arm.show_in_front = True
        bpy.ops.object.mode_set(mode='EDIT')
        arm.data.use_mirror_x = False   # 좌우 대칭은 [편집 끝내기]에서 손가락·마디 짝으로 맞춘다
        for b in arm.data.edit_bones:
            b.select = b.select_head = b.select_tail = b.name in names
        from . import view3d_override
        ov = view3d_override(context)
        if ov:
            with ov:
                bpy.ops.view3d.view_selected()
        for b in arm.data.edit_bones:
            b.select = b.select_head = b.select_tail = False
        self.report({'INFO'}, "관절을 클릭해 G로 옮기기. 끝나면 [편집 끝내기 → 주먹으로 확인]")
        return {'FINISHED'}


HAND_GROUPS = {  # 버튼: (이름, 고를 뼈를 정하는 함수(손가락 이름, 마디 번호 0부터, 마디 수))
    "ROW0": ("뿌리 줄", lambda f, i, n: i == 0 and f != "thumb"),
    "ROW1": ("둘째 줄", lambda f, i, n: i == 1 and f != "thumb"),
    "ROW2": ("끝 줄", lambda f, i, n: i == n - 1 and n > 2 and f != "thumb"),
    "index": ("검지", lambda f, i, n: f == "index"), "middle": ("중지", lambda f, i, n: f == "middle"),
    "ring": ("약지", lambda f, i, n: f == "ring"), "pinky": ("새끼", lambda f, i, n: f == "pinky"),
    "thumb": ("엄지", lambda f, i, n: f == "thumb"),
    "ALL": ("손 전체", lambda f, i, n: True),
}


class CRT_OT_hand_bones_select(bpy.types.Operator):
    bl_idname = "crt_rig.hand_bones_select"
    bl_label = "손 뼈 범위 고르기"
    bl_description = "이 범위의 관절을 한꺼번에 고른다. G로 같이 옮긴다. Shift를 누르고 누르면 지금 선택에 더한다"
    group: StringProperty()
    extend: BoolProperty(default=False)

    def invoke(self, context, event):
        self.extend = event.shift
        return self.execute(context)

    def execute(self, context):
        arm, _ = target_rig(context)
        h = context.scene.crt_hand
        if not arm:
            return {'CANCELLED'}
        if context.mode != 'EDIT_ARMATURE':
            bpy.ops.crt_rig.hand_bones_edit()
        chains = finger_chains(arm)
        pick = set()
        rule = HAND_GROUPS[self.group][1]
        for s in chains:
            if h.live_side not in ("BOTH", s):
                continue
            for f, chain in chains[s].items():
                for i, n in enumerate(chain):
                    if rule(f, i, len(chain)):
                        pick.add(n)
        mirror = arm.data.use_mirror_x
        for b in arm.data.edit_bones:
            if b.name in pick:
                b.select_head = True          # 관절(머리)만. 몸통을 고르면 다음 마디까지 끌려간다
                b.select = b.select_tail = False
            elif not self.extend:
                b.select = b.select_head = b.select_tail = False
        if pick:
            arm.data.edit_bones.active = arm.data.edit_bones[sorted(pick)[0]]
        arm.data.use_mirror_x = mirror
        self.report({'INFO'}, f"관절 {len(pick)}개 고름. G로 옮기기")
        return {'FINISHED'}


def fit_chain_to_points(arm, chain, P):
    """고른 정점 P(아마추어 좌표, 손가락 하나)의 중심선 위에 관절[J1, ..., 끝]을 놓는다.
    중심선은 주성분 방향, 뿌리 쪽은 지금 첫 관절에 가까운 끝. 관절은 원래 마디 길이 비율대로, 그 자리 단면의 가운데."""
    cen = P.mean(axis=0)
    axis = np.linalg.svd(P - cen, full_matrices=False)[2][0]
    h0 = np.array(arm.data.bones[chain[0]].head_local)
    t = (P - cen) @ axis
    if np.linalg.norm((cen + axis * t.max()) - h0) < np.linalg.norm((cen + axis * t.min()) - h0):
        axis, t = -axis, -t
    t0, t1 = float(t.min()), float(t.max())
    L = t1 - t0
    if L <= 1e-9:
        return None
    heads = [np.array(arm.data.bones[n].head_local) for n in chain] + [np.array(rest_tip(arm, chain))]
    seg = [np.linalg.norm(heads[i + 1] - heads[i]) for i in range(len(chain))]
    frac = np.concatenate([[0.0], np.cumsum(seg) / max(1e-9, sum(seg))])
    win = 0.1 * L

    def center_at(tt):
        sel = np.abs(t - tt) < win
        if sel.sum() < 4:
            sel = np.argsort(np.abs(t - tt))[:8]
        c = P[sel].mean(axis=0)
        return c + axis * (tt - float((c - cen) @ axis))   # 단면 가운데를 그 높이에 맞춘다
    pts = [center_at(t0 + f * L) for f in frac[:-1]]
    pts.append(center_at(t1 - 0.5 * win) + axis * (0.5 * win))
    return [Vector(x) for x in pts]


def keep_thumb_root(arm, chain, j):
    """엄지 [뿌리, 1, 2, 끝]: 자동 맞추기는 엄지 세 관절을 손에서 튀어나온 부분에만 놓아 뿌리가 손 밖으로 빠진다
    (술래잡기 1인칭 손에서 9.7cm). 뿌리는 원래 자리, 첫 마디 끝은 엄지가 갈라지는 자리, 가운데 마디는 남은 엄지 길이의 55%에 둔다."""
    root = Vector(arm.data.bones[chain[0]].head_local)
    pts = [Vector(p) for p in j]
    total = sum((pts[i + 1] - pts[i]).length for i in range(len(pts) - 1))

    def along(s):
        for a, b in zip(pts, pts[1:]):
            d = (b - a).length
            if s <= d:
                return a + (b - a) * (s / max(d, 1e-9))
            s -= d
        return pts[-1]
    return [root, pts[0], along(total * 0.55), pts[-1]]


def heat_weights(context, arm, me, names, scale=1.0):
    """Blender 자동 가중치(뼈에서 열이 퍼지듯)를 임시 복사본으로 계산해 {정점: [names 순서 가중치]} 행렬로 돌려준다.
    scale > 1이면 아마추어·메시 복사본을 그만큼 키워 계산한다. 작은 메시(손 0.35m)에서는 해를 못 찾아 0이 나온다."""
    scene = context.scene
    ta = arm.copy()
    ta.data = arm.data.copy()
    ta.animation_data_clear()
    for k in list(ta.keys()):
        del ta[k]
    ta.data.pose_position = 'REST'
    tmp = me.copy()
    tmp.data = me.data.copy()
    for o in (ta, tmp):
        scene.collection.objects.link(o)
    tmp.parent = None
    tmp.matrix_world = me.matrix_world.copy()
    ta.matrix_world = arm.matrix_world.copy()
    for md in list(tmp.modifiers):
        if md.type == 'ARMATURE':
            tmp.modifiers.remove(md)
    for g in list(tmp.vertex_groups):
        if g.name in names:
            tmp.vertex_groups.remove(g)
    try:
        from . import view3d_override
        if scale != 1.0:
            for o in (ta, tmp):
                o.matrix_world = Matrix.Scale(scale, 4) @ o.matrix_world
            context.view_layer.update()
            for o in context.view_layer.objects:
                o.select_set(o in (ta, tmp))
            context.view_layer.objects.active = ta
            ov = view3d_override(context)
            if ov:   # 자동 가중치는 적용된 크기로 계산하므로 배율을 메시·뼈에 굳힌다
                with ov:
                    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
            else:
                bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        context.view_layer.update()
        for o in context.view_layer.objects:
            o.select_set(o in (ta, tmp))
        for pb in ta.pose.bones:
            sel = pb.name in names
            if hasattr(pb, "select"):
                pb.select = sel
            elif hasattr(pb.bone, "select"):
                pb.bone.select = sel
        context.view_layer.objects.active = ta
        ov = view3d_override(context)
        if ov:
            with ov:
                bpy.ops.object.parent_set(type='ARMATURE_AUTO')
        else:
            bpy.ops.object.parent_set(type='ARMATURE_AUTO')
        col = {n: i for i, n in enumerate(names)}
        W = np.zeros((len(me.data.vertices), len(names)))
        tg = {g.index: g.name for g in tmp.vertex_groups}
        for v in tmp.data.vertices:
            for g in v.groups:
                n = tg.get(g.group)
                if n in col:
                    W[v.index, col[n]] = g.weight
        return W
    finally:
        # 임시 물체를 같은 연산 안에서 bpy.data에서 지우면, 이어지는 연산의 장면 계산이 지운 물체를 읽다 Blender가 꺼진다
        # (BKE_base_eval_flags, 2026-10-30에 두 번). 장면에서만 빼 두면 사용자 0인 데이터라 저장·다시 열 때 저절로 버려진다.
        for o in (tmp, ta):
            for c in list(o.users_collection):
                c.objects.unlink(o)
        context.view_layer.update()


def finger_branches(arm, me, side, co_arm):
    """손 메시를 손끝 방향 높이로 위에서부터 채워(병합 트리) 오래 따로 살아남은 가지를 찾는다.
    돌려주는 값: [(버틴 길이, 손끝 높이, 합쳐진 높이, 정점들)], 손 방향(아마추어 좌표), 손목 기준 높이 배열."""
    chs = finger_chains(arm)
    ch = chs[side]
    bones = hand_bone_set(arm, chs, side)
    gi = {g.index for g in me.vertex_groups if g.name in bones}
    inh = np.zeros(len(me.data.vertices), bool)
    for v in me.data.vertices:
        if any(g.group in gi and g.weight > 0.05 for g in v.groups):
            inh[v.index] = True
    ids = np.nonzero(inh)[0]
    if len(ids) < 50:
        return [], None, None
    P = co_arm[ids]
    cen = P.mean(axis=0)
    wrist = np.array(arm.data.bones[hand_root(arm, ch.get("middle") or next(iter(ch.values())))].head_local)
    ax = np.linalg.svd(P - cen, full_matrices=False)[2][0]
    # Short SD hands can be wider than they are long. Preserve the measured
    # fingertip direction on the wrist bone instead of treating width as length.
    wrist_bone = arm.data.bones[hand_root(arm, ch.get("middle") or next(iter(ch.values())))]
    hint = wrist_bone.get('crt_finger_direction')
    if hint is not None:
        direction = np.asarray(hint, dtype=float)
        if direction.shape == (3,) and np.isfinite(direction).all() and np.linalg.norm(direction) > 1e-8:
            ax = direction / np.linalg.norm(direction)
    if (cen - wrist) @ ax < 0:
        ax = -ax
    t = (co_arm - wrist) @ ax
    adj = {}
    for e in me.data.edges:
        a, b = e.vertices
        if inh[a] and inh[b]:
            adj.setdefault(a, []).append(b)
            adj.setdefault(b, []).append(a)
    par, birth, members, branches = {}, {}, {}, []

    def f(i):
        while par[i] != i:
            par[i] = par[par[i]]
            i = par[i]
        return i
    order = ids[np.argsort(-t[ids])]
    for v in order:
        v = int(v)
        par[v] = v
        birth[v] = t[v]
        members[v] = [v]
        roots = sorted({f(u) for u in adj.get(v, []) if u in par} - {v}, key=lambda r: -birth[r])
        if not roots:
            continue
        keep = roots[0]
        for r in roots[1:]:
            branches.append((birth[r] - t[v], birth[r], t[v], list(members[r])))
            par[r] = keep
            members[keep] += members[r]
        par[v] = keep
        members[keep].append(v)
        del members[v]
    for r in {f(x) for x in par}:
        branches.append((birth[r] - t[order[-1]], birth[r], t[order[-1]], list(members[r])))
    branches.sort(key=lambda b: -b[0])
    return branches, ax, t


def find_digits(arm, me, side, co_arm):
    """손가락 5개(손가락 4 + 엄지)를 메시 모양으로 찾아 {손가락: 정점들}. 손끝이 가장 낮은 가지가 엄지,
    엄지에서 가까운 순서로 검지·중지·약지·새끼. 못 찾으면 None."""
    br, ax, t = finger_branches(arm, me, side, co_arm)
    if len(br) < 5:
        return None, None, None
    L = br[0][0]
    others = [b for b in br[1:] if b[0] > 0.08 * L][:4]
    if len(others) < 4:
        return None, None, None
    taken = {v for b in others for v in b[3]}
    first_merge = max(b[2] for b in others)
    top = [v for v in br[0][3] if v not in taken and t[v] > first_merge]
    digs = [{"verts": top, "tip": float(t[top].max()) if top else first_merge, "base": first_merge}]
    digs += [{"verts": b[3], "tip": b[1], "base": b[2]} for b in others]
    for d in digs:
        d["cen"] = co_arm[d["verts"]].mean(axis=0)
    thumb = min(digs, key=lambda d: d["tip"])
    rest = [d for d in digs if d is not thumb]
    tc = thumb["cen"]
    rest.sort(key=lambda d: np.linalg.norm((d["cen"] - tc) - ((d["cen"] - tc) @ ax) * ax))
    out = {"thumb": thumb}
    for f, d in zip(("index", "middle", "ring", "pinky"), rest):
        out[f] = d
    return out, ax, t


class CRT_OT_hand_bones_autofit(bpy.types.Operator):
    bl_idname = "crt_rig.hand_bones_autofit"
    bl_label = "손가락 자동으로 찾아 뼈 맞추기"
    bl_description = ("메시 모양으로 손가락 5개를 찾아(손끝부터 채워 따로 살아남은 가지) 손가락마다 중심선 위에 관절을 놓는다. "
                      "손가락 뿌리는 갈림 높이보다 조금 손바닥 쪽. 끝나면 [손가락 가중치 새로 만들기] → [Delta Mush로 손 가중치 굽기]")
    bl_options = {'REGISTER', 'UNDO'}
    base_ext: FloatProperty(name="뿌리 늘림", default=0.12, min=0.0, max=0.5)
    keep_thumb_root: BoolProperty(name="엄지 뿌리 유지", default=True,
                                  description="엄지 첫 관절(손목 쪽)은 원래 자리에 두고, 엄지가 갈라지는 마디와 가운데 마디만 메시에 맞춘다. "
                                              "끄면 엄지 세 관절을 모두 손에서 튀어나온 부분에 놓는다(엄지 뿌리가 손 밖으로 빠질 수 있다)")

    def execute(self, context):
        arm, meshes = target_rig(context)
        h = context.scene.crt_hand
        if not (arm and meshes):
            self.report({'ERROR'}, "손가락 있는 캐릭터를 고르세요")
            return {'CANCELLED'}
        if context.mode != 'OBJECT':
            bpy.ops.object.mode_set(mode='OBJECT')
        if h.live_on:
            h.live_on = False
        me = meshes[0]
        hand_rest(arm)
        chains = finger_chains(arm)
        keep = arm.data.pose_position
        arm.data.pose_position = 'REST'
        context.view_layer.update()
        co = local_mesh_co(context, me)
        arm.data.pose_position = keep
        to_arm = np.array(arm.matrix_world.inverted() @ me.matrix_world)
        co_arm = co @ to_arm[:3, :3].T + to_arm[:3, 3]
        plans, failed = {}, []
        for sd in chains:
            if h.live_side not in ("BOTH", sd):
                continue
            digs, ax, t = find_digits(arm, me, sd, co_arm)
            if digs is None:
                failed.append("왼손" if sd == "L" else "오른손")
                continue
            for f, d in digs.items():
                chain = chains[sd].get(f)
                if not chain:
                    continue
                vs = np.array(d["verts"], np.int64)
                if f != "thumb" and self.base_ext > 0:
                    L = d["tip"] - d["base"]
                    lat = np.linalg.norm((co_arm - d["cen"]) - np.outer((co_arm - d["cen"]) @ ax, ax), axis=1)
                    rad = np.percentile(lat[vs], 80)
                    extra = np.nonzero((t < d["base"]) & (t > d["base"] - self.base_ext * L) & (lat < rad))[0]
                    vs = np.unique(np.concatenate([vs, extra]))
                j = fit_chain_to_points(arm, chain, co_arm[vs])
                if j is not None and f == "thumb" and self.keep_thumb_root and len(chain) == 3:
                    j = keep_thumb_root(arm, chain, j)
                if j is not None:
                    plans[tuple(chain)] = j
        if not plans:
            self.report({'ERROR'}, "손가락을 찾지 못했습니다: " + ", ".join(failed))
            return {'CANCELLED'}
        for o in context.view_layer.objects:
            o.select_set(o == arm)
        context.view_layer.objects.active = arm
        arm.hide_set(False)
        bpy.ops.object.mode_set(mode='EDIT')
        mirror = arm.data.use_mirror_x
        arm.data.use_mirror_x = False
        eb = arm.data.edit_bones
        for chain, j in plans.items():
            for k, n in enumerate(chain):
                e = eb[n]
                roll = e.roll
                e.use_connect = False
                e.head, e.tail = j[k], j[k + 1]
                e.roll = roll
        arm.data.use_mirror_x = mirror
        bpy.ops.object.mode_set(mode='OBJECT')
        _live.pop(arm.name, None)
        for o in context.view_layer.objects:
            o.select_set(o == me)
        context.view_layer.objects.active = me
        self.report({'WARNING'} if failed else {'INFO'},
                    f"손가락 {len(plans)}개 뼈를 맞춤" + (f" · 못 찾음: {', '.join(failed)}" if failed else ""))
        return {'FINISHED'}


class CRT_OT_hand_bones_fit(bpy.types.Operator):
    bl_idname = "crt_rig.hand_bones_fit"
    bl_label = "고른 정점에 손가락 뼈 맞추기"
    bl_description = ("메시 편집에서 손가락 하나의 정점(뿌리 관절부터 끝까지)을 고르고 누른다. "
                      "그 정점의 중심선 위, 단면 가운데에 관절을 원래 마디 길이 비율대로 놓는다. [원래대로]로 되돌린다")
    bl_options = {'REGISTER', 'UNDO'}
    finger: StringProperty()

    def execute(self, context):
        arm, meshes = target_rig(context)
        h = context.scene.crt_hand
        if not (arm and meshes):
            self.report({'ERROR'}, "손가락 있는 캐릭터를 고르세요")
            return {'CANCELLED'}
        me = meshes[0]
        if context.mode == 'EDIT_MESH':
            bpy.ops.object.mode_set(mode='OBJECT')   # 선택을 메시 데이터에 반영
        sel = [v.index for v in me.data.vertices if v.select]
        if len(sel) < 12:
            self.report({'ERROR'}, "메시 편집([손만 편집])에서 손가락 하나의 정점을 먼저 고르세요")
            return {'CANCELLED'}
        side = h.live_side if h.live_side in ("L", "R") else None
        chains = finger_chains(arm)
        if side is None:   # 양손이면 고른 정점에 더 가까운 손
            c = np.mean([me.matrix_world @ me.data.vertices[i].co for i in sel], axis=0)
            side = min(chains, key=lambda sd: np.linalg.norm(np.array(arm.matrix_world @ arm.data.bones[chains[sd][self.finger][0]].head_local) - c))
        chain = chains[side].get(self.finger)
        if not chain:
            return {'CANCELLED'}
        if h.live_on:
            h.live_on = False
        hand_rest(arm)
        keep = arm.data.pose_position
        arm.data.pose_position = 'REST'
        context.view_layer.update()
        co = local_mesh_co(context, me)
        arm.data.pose_position = keep
        to_arm = np.array(arm.matrix_world.inverted() @ me.matrix_world)
        P = co[sel] @ to_arm[:3, :3].T + to_arm[:3, 3]
        j = fit_chain_to_points(arm, chain, P)
        if j is None:
            return {'CANCELLED'}
        for o in context.view_layer.objects:
            o.select_set(o == arm)
        context.view_layer.objects.active = arm
        arm.hide_set(False)
        bpy.ops.object.mode_set(mode='EDIT')
        mirror = arm.data.use_mirror_x
        arm.data.use_mirror_x = False
        eb = arm.data.edit_bones
        for k, n in enumerate(chain):
            e = eb[n]
            roll = e.roll
            e.use_connect = False
            e.head, e.tail = j[k], j[k + 1]
            e.roll = roll
        arm.data.use_mirror_x = mirror
        bpy.ops.object.mode_set(mode='OBJECT')
        _live.pop(arm.name, None)
        for o in context.view_layer.objects:
            o.select_set(o == me)
        context.view_layer.objects.active = me
        bpy.ops.object.mode_set(mode='EDIT')   # 다음 손가락을 고를 수 있게 메시 편집으로 돌아간다
        bpy.ops.mesh.select_all(action='DESELECT')
        names = {"index": "검지", "middle": "중지", "ring": "약지", "pinky": "새끼", "thumb": "엄지"}
        self.report({'INFO'}, f"{'왼손' if side == 'L' else '오른손'} {names.get(self.finger, self.finger)} 뼈를 고른 정점 {len(sel)}개에 맞춤")
        return {'FINISHED'}


class CRT_OT_hand_auto_weights(bpy.types.Operator):
    bl_idname = "crt_rig.hand_auto_weights"
    bl_label = "손가락 가중치 새로 만들기"
    bl_description = ("손 영역(손목 앞쪽) 정점의 손·손가락 가중치를 Blender 자동 가중치(뼈에서 열이 퍼지듯)로 다시 만든다. "
                      "뼈를 옮긴 뒤에 쓴다. 손 바깥 가중치는 그대로. Ctrl+Z로 되돌린다")
    bl_options = {'REGISTER', 'UNDO'}

    def execute(self, context):
        arm, meshes = target_rig(context)
        h = context.scene.crt_hand
        if not (arm and meshes):
            return {'CANCELLED'}
        if context.mode != 'OBJECT':
            bpy.ops.object.mode_set(mode='OBJECT')
        if h.live_on:
            h.live_on = False
        me = meshes[0]
        chains = finger_chains(arm)
        sides = [sd for sd in chains if h.live_side in ("BOTH", sd)]
        bones = set()
        for sd in sides:
            bones |= hand_bone_set(arm, chains, sd)
        # 손 영역: 손 뼈에 0.3 넘게 붙었거나, 손가락 뼈 가까이(손가락 마디 길이 안) 있는 정점
        keep = arm.data.pose_position
        arm.data.pose_position = 'REST'
        context.view_layer.update()
        co = local_mesh_co(context, me)
        arm.data.pose_position = keep
        to_arm = np.array(arm.matrix_world.inverted() @ me.matrix_world)
        ca = co @ to_arm[:3, :3].T + to_arm[:3, 3]
        gi = {g.index for g in me.vertex_groups if g.name in bones}
        region = np.zeros(len(ca), bool)
        for v in me.data.vertices:
            if any(g.group in gi and g.weight > 0.3 for g in v.groups):
                region[v.index] = True
        for sd in sides:
            for f, chain in chains[sd].items():
                pts = [np.array(arm.data.bones[n].head_local) for n in chain] + [np.array(rest_tip(arm, chain))]
                r = max(np.linalg.norm(pts[i + 1] - pts[i]) for i in range(len(chain))) * 0.8
                for i in range(len(chain)):
                    a0, a1 = pts[i], pts[i + 1]
                    d = a1 - a0
                    tt = np.clip(((ca - a0) @ d) / max(1e-12, d @ d), 0, 1)
                    region |= np.linalg.norm(ca - (a0 + np.outer(tt, d)), axis=1) < r
        ids = np.nonzero(region)[0]
        names = sorted(bones)
        col = {n: i for i, n in enumerate(names)}
        try:
            W = heat_weights(context, arm, me, names)
            # 작은 메시는 자동 가중치가 해를 못 찾고 0을 낸다(술래잡기 1인칭 손 0.35m). 손 영역 절반 넘게 비면 10배로 키워 다시 계산한다.
            scale = 1.0
            if len(ids) and (W[ids].sum(axis=1) <= 0).mean() > 0.5:
                scale = 10.0
                W = heat_weights(context, arm, me, names, scale=scale)
        except RuntimeError as e:
            self.report({'ERROR'}, f"자동 가중치 실패: {e}")
            return {'CANCELLED'}
        if len(ids) and (W[ids].sum(axis=1) <= 0).mean() > 0.5:
            self.report({'ERROR'}, "자동 가중치가 손 영역 정점 절반 넘게 비어 있음(10배로 키워도 실패). 메시가 갈라져 있으면 [정점 합치기]부터")
            return {'CANCELLED'}
        # 손 영역 정점: 손·손가락 몫(원래 합)을 자동 가중치 비율로 다시 나눈다. 다른 뼈(팔 등) 몫은 그대로
        groups = {n: (me.vertex_groups.get(n) or me.vertex_groups.new(name=n)) for n in names}
        gidx = {g.index: g.name for g in me.vertex_groups}
        changed = 0
        for vi in ids:
            v = me.data.vertices[vi]
            own = sum(g.weight for g in v.groups if gidx.get(g.group) in bones)
            w = W[vi]
            if own <= 0 or w.sum() <= 0:
                continue
            w = w / w.sum() * own
            for n, gi_ in col.items():
                if w[gi_] > 1e-4:
                    groups[n].add([int(vi)], float(w[gi_]), 'REPLACE')
                else:
                    groups[n].remove([int(vi)])
            changed += 1
        for o in context.view_layer.objects:
            o.select_set(o == me)
        context.view_layer.objects.active = me
        me.data.update()
        h.test_result = ""
        self.report({'INFO'}, f"손 영역 정점 {changed:,}개 가중치를 자동 가중치로 다시 나눔" + (" (메시가 작아 10배로 키워 계산)" if scale != 1.0 else ""))
        return {'FINISHED'}


class CRT_OT_hand_bones_done(bpy.types.Operator):
    bl_idname = "crt_rig.hand_bones_done"
    bl_label = "편집 끝내기 → 주먹으로 확인"
    bl_description = "편집 모드를 끝내고 지금 슬라이더 자세와 늘어남 색으로 결과를 본다"

    def execute(self, context):
        arm, meshes = target_rig(context)
        h = context.scene.crt_hand
        if not arm:
            return {'CANCELLED'}
        mirrored = 0
        if context.mode == 'EDIT_ARMATURE' and h.bone_mirror and h.live_side in ("L", "R") and HAND_REST_KEY in arm:
            mirrored = apply_hand_mirror(arm, h.live_side)
        if context.mode != 'OBJECT':
            bpy.ops.object.mode_set(mode='OBJECT')
        arm.show_in_front = False
        _live.pop(arm.name, None)     # 관절이 바뀌었으니 굽힘 방향·기본 자세를 다시 잰다
        if meshes:
            for o in context.view_layer.objects:
                o.select_set(o == meshes[0])
            context.view_layer.objects.active = meshes[0]
        if not h.live_on:
            h.live_on = True
        else:
            apply_live(self, context)
        if not h.live_heat:
            h.live_heat = True
        moved = moved_hand_bones(arm)
        self.report({'INFO'}, f"옮긴 손 뼈 {len(moved)}개" + (f" (반대쪽 {mirrored}개 대칭)" if mirrored else ""))
        return {'FINISHED'}


class CRT_OT_hand_bones_reset(bpy.types.Operator):
    bl_idname = "crt_rig.hand_bones_reset"
    bl_label = "손 뼈 원래대로"
    bl_description = "손 뼈를 처음 위치로 되돌린다(편집 모드에서는 고른 뼈만, 아니면 고른 손 전체)"
    bl_options = {'REGISTER', 'UNDO'}

    def execute(self, context):
        arm, _ = target_rig(context)
        h = context.scene.crt_hand
        if not arm or HAND_REST_KEY not in arm:
            return {'CANCELLED'}
        snap = json.loads(arm[HAND_REST_KEY])
        was_edit = context.mode == 'EDIT_ARMATURE'
        if not was_edit:
            for o in context.view_layer.objects:
                o.select_set(o == arm)
            context.view_layer.objects.active = arm
            bpy.ops.object.mode_set(mode='EDIT')
        side_names = set(hand_bone_names(arm, h.live_side))
        n = 0
        mirror = arm.data.use_mirror_x
        arm.data.use_mirror_x = False
        for b in arm.data.edit_bones:
            if b.name in snap and (b.select or b.select_head if was_edit else b.name in side_names):
                b.head, b.tail = Vector(snap[b.name][0]), Vector(snap[b.name][1])
                n += 1
        arm.data.use_mirror_x = mirror
        if not was_edit:
            bpy.ops.object.mode_set(mode='OBJECT')
            _live.pop(arm.name, None)
            apply_live(self, context)
        self.report({'INFO'}, f"손 뼈 {n}개를 처음 위치로")
        return {'FINISHED'}


# ---------------------------------------------------------------- 연산자

class CRT_OT_hand_test(bpy.types.Operator):
    bl_idname = "crt_rig.hand_test"
    bl_label = "손 검사 자세 재기"
    bl_description = ("편 손·반쯤 쥠·주먹·엄지 접기를 잠깐 걸어 손 영역의 늘어남·찌그러진 면·뒤집힌 면을 잰다. "
                      "끝나면 원래 자세로 돌아간다")

    def execute(self, context):
        arm, meshes = target_rig(context)
        h = context.scene.crt_hand
        if not (arm and meshes):
            self.report({'ERROR'}, "손가락 있는 캐릭터를 고르세요")
            return {'CANCELLED'}
        if context.mode != 'OBJECT':
            bpy.ops.object.mode_set(mode='OBJECT')
        r = run_hand_test(context, arm, meshes, h.side, h.axis)
        if r is None:
            self.report({'ERROR'}, "손가락 뼈를 찾지 못했습니다")
            return {'CANCELLED'}
        prev = json.loads(h.test_result) if h.test_result else None
        if prev and prev.get("side") == r.get("side") and "poses" in prev:
            r["before"] = prev["poses"]
        h.test_result = json.dumps(r, ensure_ascii=False)
        fist = r.get("poses", {}).get("FIST", {})
        self.report({'INFO'}, f"주먹: 늘어남 {fist.get('stretch_mm')}mm · 뒤집힌 면 {fist.get('flipped')}개")
        return {'FINISHED'}


class CRT_OT_hand_preview(bpy.types.Operator):
    bl_idname = "crt_rig.hand_preview"
    bl_label = "자세 보기"
    bl_description = "고른 손 자세를 화면에 걸어 본다(키는 넣지 않는다). 동작을 다시 고르거나 [원래대로]를 누르면 풀린다"
    pose: StringProperty()

    def execute(self, context):
        arm, _ = target_rig(context)
        h = context.scene.crt_hand
        chains = finger_chains(arm) if arm else {}
        if h.side not in chains:
            return {'CANCELLED'}
        names = [n for c in chains[h.side].values() for n in c]
        with PoseScope(context, arm, names):
            dirs = curl_dirs(context, arm, chains, h.side, h.axis)
        if arm.animation_data and arm.animation_data.action and not self.pose == "RESET":
            h.held_action = arm.animation_data.action.name
            arm.animation_data.action = None
        if self.pose == "RESET":
            set_all = [arm.pose.bones[n] for n in names]
            for pb in set_all:
                pb.rotation_mode = 'QUATERNION'
                pb.rotation_quaternion = Quaternion()
            act = bpy.data.actions.get(h.held_action)
            if act:
                arm.animation_data.action = act
            h.held_action = ""
        else:
            pose_hand(context, arm, chains, h.side, self.pose, dirs)
        context.view_layer.update()
        return {'FINISHED'}


class CRT_OT_hand_key(bpy.types.Operator):
    bl_idname = "crt_rig.hand_key"
    bl_label = "손 포즈 키 넣기"
    bl_description = "지금 프레임에 고른 손 자세를 손가락 뼈 키로 넣는다. 편집본 동작에서만 된다"
    bl_options = {'REGISTER', 'UNDO'}

    def execute(self, context):
        arm, _ = target_rig(context)
        h = context.scene.crt_hand
        act = arm.animation_data.action if arm and arm.animation_data else None
        if not act:
            self.report({'ERROR'}, "동작을 먼저 고르세요")
            return {'CANCELLED'}
        if find_rig(context)[0] and not require_copy(self, act):
            return {'CANCELLED'}
        if h.side not in finger_chains(arm):
            self.report({'ERROR'}, "손가락 뼈를 찾지 못했습니다")
            return {'CANCELLED'}
        n = key_hand_pose(context, arm, h.side, h.key_pose, h.key_amount / 100.0, h.axis)
        self.report({'INFO'}, f"{context.scene.frame_current}f에 손가락 뼈 {n}개 키")
        return {'FINISHED'}


class CRT_OT_hand_transfer(bpy.types.Operator):
    bl_idname = "crt_rig.hand_transfer"
    bl_label = "손 가중치 옮겨오기"
    bl_description = ("고른 원본 메시에서 손 영역 가중치를 가져온다. 가까운 면의 거리·법선 각도가 기준 안인 정점만 그대로 가져오고, "
                      "나머지는 주변 값으로 매끄럽게 채운다(Robust Skin Weights Transfer 방식). Ctrl+Z로 되돌린다")
    bl_options = {'REGISTER', 'UNDO'}

    def execute(self, context):
        arm, meshes = target_rig(context)
        h = context.scene.crt_hand
        src = h.source
        if not (arm and meshes and src and src.type == 'MESH' and src != meshes[0]):
            self.report({'ERROR'}, "가중치를 가져올 원본 메시를 고르세요(대상과 다른 메시)")
            return {'CANCELLED'}
        if context.mode != 'OBJECT':
            bpy.ops.object.mode_set(mode='OBJECT')
        chains = finger_chains(arm)
        sides = [h.side] if not h.both_sides else list(chains)
        bones = set()
        for s in sides:
            bones |= hand_bone_set(arm, chains, s)
        dst = meshes[0]
        region = hand_region(dst, bones)
        # 손목 쪽 한 겹 더: 손과 팔이 만나는 곳도 같이 맞춘다
        adj = mesh_adjacency(dst)
        grow = set(region.tolist())
        for vi in list(grow):
            grow.update(adj[vi])
        region = np.array(sorted(grow), np.int64)
        names = sorted({g.name for g in dst.vertex_groups} | {g.name for g in src.vertex_groups if g.name in arm.data.bones})
        names = [n for n in names if n in arm.data.bones]
        W, matched, filled = transfer_weights(src, dst, region, names, h.dist_pct / 100.0, h.angle_deg)
        write_weights(dst, W, names, region)
        dst.data.update()
        h.transfer_result = json.dumps({"region": int(len(region)), "matched": matched, "filled": filled})
        self.report({'INFO'}, f"손 영역 정점 {len(region)}개: 가져옴 {matched} · 채움 {filled}")
        return {'FINISHED'}


class CRT_OT_hand_bake(bpy.types.Operator):
    bl_idname = "crt_rig.hand_bake"
    bl_label = "Delta Mush로 손 가중치 굽기"
    bl_description = ("손을 여러 자세로 접어 Delta Mush(Corrective Smooth) 결과를 기록하고, 일반 가중치가 그 모양을 따라가도록 손 영역 가중치를 다시 푼다. "
                      "Unity에는 가중치만 들어간다. 앞뒤로 손 검사를 재서 더 나빠지면 되돌린다")
    bl_options = {'REGISTER', 'UNDO'}

    def execute(self, context):
        arm, meshes = target_rig(context)
        h = context.scene.crt_hand
        if not (arm and meshes):
            self.report({'ERROR'}, "손가락 있는 캐릭터를 고르세요")
            return {'CANCELLED'}
        if context.mode != 'OBJECT':
            bpy.ops.object.mode_set(mode='OBJECT')
        chains = finger_chains(arm)
        sides = list(chains) if h.both_sides else [h.side]
        if not sides or not all(s in chains for s in sides):
            self.report({'ERROR'}, "손가락 뼈를 찾지 못했습니다")
            return {'CANCELLED'}
        me = meshes[0]
        if len(seam_pairs(np.array([v.co[:] for v in me.data.vertices]), np.arange(len(me.data.vertices)), 1e-6)):
            self.report({'WARNING'}, "갈라진 정점이 있습니다. 5. 메시 정리의 [정점 합치기]를 먼저 하면 손이 덜 찢어집니다")
        before = {s: fist_score(context, arm, me, s, 'AUTO') for s in sides}
        backup = me.data.copy()
        n, e0, e1 = bake_mush_weights(context, arm, me, sides, h.mush_iters)
        after = {s: fist_score(context, arm, me, s, 'AUTO') for s in sides}

        def bad(r):
            return sum(r[s]["FIST"]["stretch_mm"] + r[s]["HALF"]["stretch_mm"] + r[s]["FIST"]["seam_gap_mm"] for s in sides)
        reverted = h.autofix_guard and bad(after) > bad(before)
        if reverted:
            new = me.data
            me.data = backup
            bpy.data.meshes.remove(new)
        else:
            bpy.data.meshes.remove(backup)
        h.autofix_result = json.dumps({"before": before, "after": after, "verts": n, "err": [e0, e1], "reverted": reverted},
                                      ensure_ascii=False)
        h.test_result = ""
        msg = " / ".join(f"{s} 주먹 늘어남 {before[s]['FIST']['stretch_mm']}→{after[s]['FIST']['stretch_mm']}mm" for s in sides)
        self.report({'WARNING'} if reverted else {'INFO'}, ("더 나빠져서 되돌림: " if reverted else "") + msg)
        return {'FINISHED'}


class CRT_OT_hand_edit(bpy.types.Operator):
    bl_idname = "crt_rig.hand_edit"
    bl_label = "손만 편집"
    bl_description = "고른 손 영역만 남기고 편집 모드로 들어간다. 루프 컷(Ctrl+R)으로 관절에 고리를 직접 넣을 수 있다"
    leave: BoolProperty(default=False)

    def execute(self, context):
        arm, meshes = target_rig(context)
        h = context.scene.crt_hand
        if not meshes:
            return {'CANCELLED'}
        me = meshes[0]
        if self.leave:
            if context.mode == 'EDIT_MESH':
                bpy.ops.mesh.reveal(select=False)
                bpy.ops.object.mode_set(mode='OBJECT')
            return {'FINISHED'}
        chains = finger_chains(arm)
        if h.side not in chains:
            return {'CANCELLED'}
        if context.mode != 'OBJECT':
            bpy.ops.object.mode_set(mode='OBJECT')
        region = set(hand_region(me, hand_bone_set(arm, chains, h.side)).tolist())
        for v in me.data.vertices:
            v.select = v.index in region
            v.hide = False
        for e in me.data.edges:
            e.select = all(i in region for i in e.vertices)
        for p in me.data.polygons:
            p.select = all(i in region for i in p.vertices)
        for o in context.view_layer.objects:
            o.select_set(o == me)
        context.view_layer.objects.active = me
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.hide(unselected=True)
        from . import view3d_override
        ov = view3d_override(context)
        if ov:
            with ov:
                bpy.ops.view3d.view_selected()
        self.report({'INFO'}, f"손 정점 {len(region):,}개. Ctrl+R로 관절에 고리 넣기, 끝나면 [편집 끝내기]")
        return {'FINISHED'}


# ---------------------------------------------------------------- 패널

POSE_ROWS = (("stretch_mm", "늘어남 mm"), ("seam_gap_mm", "찢어짐 mm"), ("squash_min", "최소 면적비"), ("squashed", "찌그러진 면"),
             ("flipped", "뒤집힌 면"), ("pen_mm", "파고듦 mm"), ("pen_verts", "파고든 정점"), ("volume_pct", "부피 %"))


class CRT_PT_hand(bpy.types.Panel):
    bl_label = "4++. 손가락 (손 검사·포즈·가중치)"
    bl_space_type = 'VIEW_3D'
    bl_region_type = 'UI'
    bl_category = "Character Rig"
    bl_parent_id = "CRT_PT_main"
    bl_options = {'DEFAULT_CLOSED'}

    def draw(self, context):
        h = context.scene.crt_hand
        arm, meshes = target_rig(context)
        col = self.layout.column()
        if not arm:
            col.label(text="손가락 있는 캐릭터의 뼈나 메시를 고르세요", icon='INFO')
            return
        chains = finger_chains(arm)
        if not chains:
            col.label(text=f"{arm.name}: 손가락 뼈가 없는 리그입니다", icon='INFO')
            col.label(text="(캐릭터 v6는 손가락 없음. 손 전체가 한 뼈로 움직임)")
            return
        col.label(text=f"{arm.name}: " + " · ".join(f"{'왼손' if s == 'L' else '오른손'} 손가락 {len(c)}개" for s, c in sorted(chains.items())),
                  icon='VIEW_PAN')
        row = col.row(align=True)
        row.prop(h, "side", expand=True)
        row.prop(h, "axis", text="")

        box = col.box()
        box.label(text="손 움직여 보며 고치기", icon='HAND')
        row = box.row(align=True)
        row.prop(h, "live_on", toggle=True, icon='PAUSE' if h.live_on else 'PLAY')
        row.prop(h, "live_side", text="")
        row = box.row(align=True)
        for k in ("OPEN", "HALF", "GRIP", "FIST", "THUMB"):
            row.operator(CRT_OT_live_preset.bl_idname, text=LIVE_PRESETS[k][0]).preset = k
        sub = box.column(align=True)
        sub.active = h.live_on
        for f, lab in zip(LIVE_FINGERS, ("검지", "중지", "약지", "새끼", "엄지")):
            sub.prop(h, "c_" + f, text=lab, slider=True)
        row = box.row(align=True)
        row.prop(h, "live_heat", toggle=True, icon='COLOR')
        row.operator(CRT_OT_hand_paint.bl_idname, icon='BRUSH_DATA')
        box.operator(CRT_OT_palm_flip.bl_idname, icon='ARROW_LEFTRIGHT')
        if context.mode == 'EDIT_ARMATURE':
            box.label(text="뼈 편집 중이라 손이 안 움직임 → [편집 끝내기] 또는 Tab", icon='ERROR')
        if context.mode == 'PAINT_WEIGHT':
            box.label(text="칠하기 중: Ctrl+클릭 뼈 고르기, 슬라이더로 자세 바꿔 보기", icon='INFO')

        box = col.box()
        box.label(text="손 뼈 위치 고치기 (관절 자리)", icon='BONE_DATA')
        fit = box.column(align=True)
        fit.operator(CRT_OT_hand_bones_autofit.bl_idname, icon='AUTO')
        fit.label(text="안 맞으면 반자동: [손만 편집] → 손가락 정점 고르기 → 버튼", icon='SNAP_ON')
        row = fit.row(align=True)
        for k, lab in (("index", "검지"), ("middle", "중지"), ("ring", "약지"), ("pinky", "새끼"), ("thumb", "엄지")):
            row.operator(CRT_OT_hand_bones_fit.bl_idname, text=lab).finger = k
        fit.operator(CRT_OT_hand_auto_weights.bl_idname, icon='MOD_VERTEX_WEIGHT')
        fit.operator(CRT_OT_hand_mirror_from.bl_idname, icon='MOD_MIRROR')
        row = box.row(align=True)
        row.prop(h, "bone_mirror")
        row.operator(CRT_OT_hand_bones_edit.bl_idname, icon='EDITMODE_HLT')
        row = box.row(align=True)
        row.operator(CRT_OT_hand_bones_done.bl_idname, icon='CHECKMARK')
        row.operator(CRT_OT_hand_bones_reset.bl_idname, text="원래대로", icon='LOOP_BACK')
        sel = box.column(align=True)
        sel.label(text="범위 고르기 (Shift+클릭은 더하기) → G로 같이 옮기기")
        for keys in (("ROW0", "ROW1", "ROW2", "ALL"), ("index", "middle", "ring", "pinky", "thumb")):
            row = sel.row(align=True)
            for k in keys:
                row.operator(CRT_OT_hand_bones_select.bl_idname, text=HAND_GROUPS[k][0]).group = k
        row = box.row(align=True)
        row.prop(context.scene.tool_settings, "use_proportional_edit", text="부드럽게 같이 옮기기", toggle=True, icon='PROP_ON')
        if context.scene.tool_settings.use_proportional_edit:
            row.label(text="옮기는 중 마우스 휠로 범위 조절")
        moved = moved_hand_bones(arm)
        if moved:
            sub = box.column(align=True)
            sub.label(text=f"옮긴 손 뼈 {len(moved)}개 (관절 이동 mm)")
            for n, d in moved[:10]:
                sub.label(text=f"  {n}: {d:.1f}")
            if len(moved) > 10:
                sub.label(text=f"  외 {len(moved) - 10}개")
        if context.mode == 'EDIT_ARMATURE':
            box.label(text="관절 클릭 → G로 옮기기 · 원래대로는 고른 뼈만", icon='INFO')

        box = col.box()
        box.label(text="손 검사 (편 손·반쯤·주먹·엄지)", icon='VIEWZOOM')
        box.operator(CRT_OT_hand_test.bl_idname, icon='HAND')
        if h.test_result:
            r = json.loads(h.test_result)
            if "error" in r:
                box.label(text=r["error"], icon='ERROR')
            else:
                grid = box.grid_flow(row_major=True, columns=5, even_columns=False, align=True)
                grid.label(text="")
                for p in ("OPEN", "HALF", "FIST", "THUMB"):
                    grid.label(text=POSES[p][0])
                for key, lab in POSE_ROWS:
                    grid.label(text=lab)
                    for p in ("OPEN", "HALF", "FIST", "THUMB"):
                        v = r["poses"].get(p, {}).get(key)
                        b = (r.get("before") or {}).get(p, {}).get(key)
                        bad = key == "flipped" and v and v > 0
                        txt = f"{b}→{v}" if b is not None and b != v else str(v)
                        grid.label(text=txt, icon='ERROR' if bad else 'NONE')
                box.label(text=f"손 영역 정점 {r['verts']:,}개 · 다시 재면 전→후로 보임")

        box = col.box()
        box.label(text="손 면 정리 (주먹 접힘·늘어남 줄이기)", icon='MOD_SMOOTH')
        row = box.row(align=True)
        row.prop(h, "mush_iters")
        row.prop(h, "autofix_guard")
        box.prop(h, "both_sides")
        box.operator(CRT_OT_hand_bake.bl_idname, icon='MODIFIER')
        if h.autofix_result:
            a = json.loads(h.autofix_result)
            for s in sorted(a["before"]):
                b, f = a["before"][s], a["after"][s]
                box.label(text=f"{'왼손' if s == 'L' else '오른손'} 주먹 늘어남 {b['FIST']['stretch_mm']}→{f['FIST']['stretch_mm']}mm · "
                               f"반쯤 {b['HALF']['stretch_mm']}→{f['HALF']['stretch_mm']}mm",
                          icon='LOOP_BACK' if a["reverted"] else 'CHECKMARK')
            box.label(text="더 나빠져 되돌림" if a["reverted"] else f"손 영역 정점 {a['verts']:,}개 가중치 다시 풂")
        box.label(text="수동: 손만 남기고 Ctrl+R(루프 컷)로 관절에 고리")
        row = box.row(align=True)
        row.operator(CRT_OT_hand_edit.bl_idname, text="손만 편집", icon='EDITMODE_HLT').leave = False
        row.operator(CRT_OT_hand_edit.bl_idname, text="편집 끝내기", icon='OBJECT_DATAMODE').leave = True

        box = col.box()
        box.label(text="동작 손 검사 (집게 손·손가락 벌림)", icon='SEQ_LUMA_WAVEFORM')
        row = box.row(align=True)
        row.prop(h, "pinch_min")
        row.operator(CRT_OT_hand_scan.bl_idname, icon='VIEWZOOM')
        if h.scan_result:
            rows = json.loads(h.scan_result)
            grid = box.grid_flow(row_major=True, columns=4, even_columns=False, align=True)
            for t in ("동작", "손", "엄지~검지", "검지~새끼"):
                grid.label(text=t)
            for r in sorted(rows, key=lambda r: (r["pinch_cm"] if r["pinch_cm"] is not None else 99))[:24]:
                bad = r["pinch_cm"] is not None and r["pinch_cm"] < h.pinch_min
                grid.label(text=r["action"].split("|")[-1])
                grid.label(text="왼손" if r["side"] == "L" else "오른손")
                grid.label(text=f"{r['pinch_cm']}cm ({r['pinch_frame']}f)", icon='ERROR' if bad else 'NONE')
                grid.label(text=f"{r['spread_cm']}cm")
            box.label(text="손끝 = 마지막 관절에서 앞 마디만큼. 수치를 통과해도 렌더를 눈으로 본다")

        box = col.box()
        box.label(text="손 자세 보기·키 넣기 (동작에 손 맞추기)", icon='KEYFRAME')
        row = box.row(align=True)
        for p in ("OPEN", "HALF", "GRIP", "FIST"):
            row.operator(CRT_OT_hand_preview.bl_idname, text=POSES[p][0]).pose = p
        box.operator(CRT_OT_hand_preview.bl_idname, text="원래대로", icon='LOOP_BACK').pose = "RESET"
        row = box.row(align=True)
        row.prop(h, "key_pose", text="")
        row.prop(h, "key_amount", slider=True)
        box.operator(CRT_OT_hand_key.bl_idname, icon='KEY_HLT')

        box = col.box()
        box.label(text="손 가중치 옮겨오기 (잘 된 손에서)", icon='MOD_DATA_TRANSFER')
        box.prop(h, "source", text="원본")
        row = box.row(align=True)
        row.prop(h, "dist_pct")
        row.prop(h, "angle_deg")
        box.prop(h, "both_sides")
        box.operator(CRT_OT_hand_transfer.bl_idname, icon='IMPORT')
        if h.transfer_result:
            t = json.loads(h.transfer_result)
            box.label(text=f"정점 {t['region']:,}개: 가져옴 {t['matched']:,} · 채움 {t['filled']:,}")
        box.label(text="옮긴 뒤 [손 검사]를 다시 눌러 전후를 본다")


def mesh_poll(self, obj):
    return obj.type == 'MESH'


class CRT_HandSettings(bpy.types.PropertyGroup):
    side: EnumProperty(name="손", items=[("L", "왼손", ""), ("R", "오른손", "")], default="R")
    axis: EnumProperty(name="굽힘 축", items=[("AUTO", "축 자동", "손가락 방향과 손바닥 방향으로 굽힘 축을 계산한다(뼈 축이 어긋난 GLB도 됨)"),
                                            ("X", "X축", "X축으로만"), ("Z", "Z축", "Z축으로만")],
                       default="AUTO", description="손가락이 굽는 뼈 축. 방향(+/−)은 손바닥 쪽으로 자동으로 고른다")
    test_result: StringProperty(default="")
    key_pose: EnumProperty(name="손 자세", items=[(k, v[0], "") for k, v in POSES.items()], default="GRIP")
    key_amount: IntProperty(name="세기(%)", default=100, min=0, max=100, subtype='PERCENTAGE')
    held_action: StringProperty(default="")
    source: PointerProperty(name="원본 메시", type=bpy.types.Object, poll=mesh_poll,
                            description="가중치를 가져올, 손이 잘 움직이는 메시(같은 뼈 이름)")
    dist_pct: FloatProperty(name="거리(%)", default=5.0, min=0.1, max=20.0,
                            description="손 영역 크기(대각선) 대비 이 거리 안의 면만 그대로 가져온다. 논문 기본 5%")
    angle_deg: FloatProperty(name="각도(°)", default=30.0, min=1.0, max=90.0,
                             description="법선이 이 각도 안일 때만 그대로 가져온다. 논문 기본 30°")
    both_sides: BoolProperty(name="양손 모두", default=True)
    transfer_result: StringProperty(default="")
    mush_iters: IntProperty(name="매끈 반복", default=10, min=2, max=40, description="Delta Mush(Corrective Smooth) 반복 횟수")
    pinch_min: FloatProperty(name="최소(cm)", default=PINCH_MIN_CM, min=0.0, max=10.0,
                             description="엄지 끝과 검지 끝이 이보다 가까우면 집게 손으로 본다")
    scan_result: StringProperty(default="")
    live_on: BoolProperty(name="손 움직이기", default=False, update=live_toggle,
                          description="켜면 동작을 잠깐 떼고 슬라이더로 손가락을 굽힌다. 끄면 원래 동작으로 돌아간다")
    live_side: EnumProperty(name="손", items=[("BOTH", "양손", ""), ("R", "오른손", ""), ("L", "왼손", "")], default="BOTH",
                            update=apply_live)
    c_index: IntProperty(name="검지", default=0, min=0, max=100, subtype='PERCENTAGE', update=apply_live)
    c_middle: IntProperty(name="중지", default=0, min=0, max=100, subtype='PERCENTAGE', update=apply_live)
    c_ring: IntProperty(name="약지", default=0, min=0, max=100, subtype='PERCENTAGE', update=apply_live)
    c_pinky: IntProperty(name="새끼", default=0, min=0, max=100, subtype='PERCENTAGE', update=apply_live)
    c_thumb: IntProperty(name="엄지", default=0, min=0, max=100, subtype='PERCENTAGE', update=apply_live)
    live_heat: BoolProperty(name="늘어남 색 보기", default=False, update=heat_toggle,
                            description="지금 자세에서 늘어난 곳을 초록, 노랑, 빨강으로 칠한다. 슬라이더를 움직이면 같이 바뀐다")
    bone_mirror: BoolProperty(name="좌우 대칭", default=True,
                              description="한 손(왼손 또는 오른손)을 고쳤을 때 [편집 끝내기]에서 반대쪽 손을 좌우 반전해 같게 맞춘다")
    autofix_guard: BoolProperty(name="나빠지면 되돌리기", default=True)
    autofix_result: StringProperty(default="")


SIDE_SWAP = (("LJ_", "RJ_"), ("Left", "Right"), ("left", "right"), (".L", ".R"), ("_L", "_R"), (".l", ".r"), ("_l", "_r"))


def swap_side(name):
    """뼈 이름의 왼쪽·오른쪽 표시를 맞바꾼다(LJ_↔RJ_, Left↔Right, .L↔.R 등)."""
    for a, b in SIDE_SWAP:
        if a in name:
            return name.replace(a, b)
        if b in name:
            return name.replace(b, a)
    return name


class CRT_OT_hand_mirror_from(bpy.types.Operator):
    bl_idname = "crt_rig.hand_mirror_from"
    bl_label = "반대 손에서 거울로 가져오기"
    bl_description = ("왼손·오른손이 따로 있는 리그에서, 반대 손 리그의 뼈 자리와 가중치를 X축 거울로 가져온다. "
                      "두 손 메시가 정확히 거울상일 때만 된다(정점 수가 같고 거울 자리가 1mm 안에서 맞아야 함). 반대 손은 다른 장면에 있어도 된다")
    bl_options = {'REGISTER', 'UNDO'}

    def execute(self, context):
        from mathutils.kdtree import KDTree
        arm, meshes = target_rig(context)
        if not (arm and meshes):
            self.report({'ERROR'}, "손가락 있는 캐릭터를 고르세요")
            return {'CANCELLED'}
        me = meshes[0]
        names = {b.name for b in arm.data.bones}
        src = next((o for o in bpy.data.objects if o.type == 'ARMATURE' and o is not arm and o.data is not arm.data
                    and not o.name.startswith("원본비교_") and {swap_side(b.name) for b in o.data.bones} == names), None)
        if not src:
            self.report({'ERROR'}, "뼈 이름이 좌우만 다른 반대 손 리그를 못 찾음(먼저 반대 손 FBX도 불러오세요)")
            return {'CANCELLED'}
        sm = max((o for o in bpy.data.objects if o.type == 'MESH' and o.parent_type != 'BONE'
                  and any(md.type == 'ARMATURE' and md.object == src for md in o.modifiers)),
                 key=lambda o: len(o.data.vertices), default=None)
        if not sm or len(sm.data.vertices) != len(me.data.vertices):
            self.report({'ERROR'}, "반대 손 메시의 정점 수가 다름 → 거울상이 아님")
            return {'CANCELLED'}
        if context.mode != 'OBJECT':
            bpy.ops.object.mode_set(mode='OBJECT')

        def local(o, a):
            m = a.matrix_world.inverted() @ o.matrix_world
            return [m @ v.co for v in o.data.vertices]
        tco, sco = local(me, arm), local(sm, src)
        kd = KDTree(len(sco))
        for i, c in enumerate(sco):
            kd.insert(Vector((-c.x, c.y, c.z)), i)
        kd.balance()
        pairs, worst = [], 0.0
        for c in tco:
            _, j, d = kd.find(c)
            pairs.append(j)
            worst = max(worst, d)
        if worst > 1e-3:
            self.report({'ERROR'}, f"메시가 거울상이 아님(가장 먼 정점 {worst * 100:.2f}cm)")
            return {'CANCELLED'}
        # 뼈: 반대 손 뼈 머리·꼬리를 X 거울로. roll은 지금 값 그대로
        for o in context.view_layer.objects:
            o.select_set(o == arm)
        context.view_layer.objects.active = arm
        bpy.ops.object.mode_set(mode='EDIT')
        mirror = arm.data.use_mirror_x
        arm.data.use_mirror_x = False
        for e in arm.data.edit_bones:
            b = src.data.bones[swap_side(e.name)]
            roll = e.roll
            e.use_connect = False
            e.head = (-b.head_local.x, b.head_local.y, b.head_local.z)
            e.tail = (-b.tail_local.x, b.tail_local.y, b.tail_local.z)
            e.roll = roll
        arm.data.use_mirror_x = mirror
        bpy.ops.object.mode_set(mode='OBJECT')
        # 가중치: 짝 정점의 가중치를 뼈 이름 좌우만 바꿔 그대로
        sg = {g.index: swap_side(g.name) for g in sm.vertex_groups}
        groups = {}
        for n in names:
            groups[n] = me.vertex_groups.get(n) or me.vertex_groups.new(name=n)
            groups[n].remove(list(range(len(me.data.vertices))))
        sv = sm.data.vertices
        for i, j in enumerate(pairs):
            for g in sv[j].groups:
                n = sg.get(g.group)
                if n in groups and g.weight > 0:
                    groups[n].add([i], g.weight, 'REPLACE')
        me.data.update()
        for o in context.view_layer.objects:
            o.select_set(o == me)
        context.view_layer.objects.active = me
        _live.pop(arm.name, None)
        context.scene.crt_hand.test_result = ""
        self.report({'INFO'}, f"{src.name}에서 뼈 {len(names)}개와 정점 {len(pairs):,}개 가중치를 거울로 가져옴(정점 짝 오차 {worst * 1000:.2f}mm)")
        return {'FINISHED'}


classes = (CRT_HandSettings, CRT_OT_hand_test, CRT_OT_hand_preview, CRT_OT_hand_key, CRT_OT_hand_transfer,
           CRT_OT_hand_bake, CRT_OT_hand_scan, CRT_OT_hand_edit, CRT_OT_live_preset, CRT_OT_hand_paint, CRT_OT_palm_flip,
           CRT_OT_hand_bones_edit, CRT_OT_hand_bones_done, CRT_OT_hand_bones_reset, CRT_OT_hand_bones_select, CRT_OT_hand_bones_fit,
           CRT_OT_hand_auto_weights, CRT_OT_hand_bones_autofit, CRT_OT_hand_mirror_from)
panels = (CRT_PT_hand,)


def register():
    for c in classes:
        bpy.utils.register_class(c)
    bpy.types.Scene.crt_hand = bpy.props.PointerProperty(type=CRT_HandSettings)


def unregister():
    del bpy.types.Scene.crt_hand
    for c in reversed(classes):
        bpy.utils.unregister_class(c)
