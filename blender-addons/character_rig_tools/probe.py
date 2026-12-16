# 캐릭터 리그 도구 추가 기능: 메시 정리 순서, 프레임 뽑기, 후보 비교, 교훈 기록.

# 위키 "3D 에셋·애니메이션 파이프라인 가이드" 3-3절(정리 순서)과 4장(Propose → Probe → Compose)을 버튼으로 옮겼다.

# 프레임 JSON은 키트 blender-dump-frames.py와 같은 형식이라 키트의 probe-metrics.py로도 읽힌다.

import datetime

import json

import math

import os

import re

from types import SimpleNamespace



import bmesh

import bpy

import numpy as np

from bpy.props import BoolProperty, EnumProperty, FloatProperty, StringProperty



from . import DEFAULT_EXPORT_DIR, TAKE_KEY, assign_action, find_ghost, find_rig, sync_ghost_action

from . import probe_metrics as pm

from .extras import decimate_mods



EDGE_BONES = r"shoulder|arm|elbow|clavicle"   # 키트 기본값: 어깨·팔 영역 간선만 늘어남을 잰다

MAX_VERTS, MAX_EDGES = 3000, 1500             # 키트 기본값

METRIC_ROWS = [k for k in pm.ORDER if k not in ("file_mb", "renders")]

# 사이드바 폭에 맞춘 짧은 이름. 저장하는 표(md)는 키트 이름 그대로 쓴다

SHORT = {"effector_err_max_m": "손·발 오차 m", "stretch_max_mm": "늘어남 mm", "foot_slide_cm": "발 미끄럼 cm",

         "ground_penetration_cm": "바닥 관통 cm", "ground_float_cm": "바닥 뜸 cm", "seam_rot_deg": "이음새 °",

         "seam_pos_cm": "이음새 cm", "open_edges": "열린 모서리", "triangles": "삼각형"}





# ---------------------------------------------------------------- 공용



def open_edges(d):

    """면 하나에만 붙은 모서리 수."""

    if not len(d.edges):

        return 0

    ek = np.empty(len(d.loops), dtype=np.int64)

    d.loops.foreach_get("edge_index", ek)

    return int((np.bincount(ek, minlength=len(d.edges)) == 1).sum())





def out_dir(context, sub):

    s = context.scene.crt_rig

    base = bpy.path.abspath(s.export_dir) if s.export_dir else DEFAULT_EXPORT_DIR

    path = os.path.join(base, sub)

    os.makedirs(path, exist_ok=True)

    return path





def slug(text):

    return re.sub(r"[^0-9A-Za-z가-힣_-]+", "-", text).strip("-") or "clip"





def object_mode(context):

    if context.mode != 'OBJECT':

        bpy.ops.object.mode_set(mode='OBJECT')





def candidates(context):

    p = context.scene.crt_probe

    return json.loads(p.candidates) if p.candidates else []





def save_candidates(context, items):

    context.scene.crt_probe.candidates = json.dumps(items, ensure_ascii=False)





# ---------------------------------------------------------------- ① 메시 정리 순서



class CRT_OT_clean_mesh(bpy.types.Operator):

    bl_idname = "crt_rig.clean_mesh"

    bl_label = "정점 합치기 → 노멀 다시"

    bl_description = ("가이드 3-3 순서대로 겹친 정점을 합치고, 커스텀 노멀을 지운 뒤 각도 기준으로 다시 매끈하게 한다. "

                      "면 줄이기(아래)는 이 뒤에 걸린다. Ctrl+Z로 되돌릴 수 있다")

    bl_options = {'REGISTER', 'UNDO'}



    def execute(self, context):

        arm, meshes = find_rig(context)

        if not meshes:   # 캐릭터가 아닌 캐릭터: 고른 메시(또는 손가락 뼈 그룹이 있는 몸) 하나만

            from .hand import target_rig

            arm, meshes = target_rig(context)

            meshes = meshes[:1]

        if not meshes:

            return {'CANCELLED'}

        object_mode(context)

        p = context.scene.crt_probe

        res = {"verts": [0, 0], "open": [0, 0]}

        for me in meshes:

            d = me.data

            res["verts"][0] += len(d.vertices)

            res["open"][0] += open_edges(d)

            # 거리는 m 기준. 메시 좌표가 cm 단위로 들어와 오브젝트 배율로 줄인 경우도 맞춘다

            dist = p.merge_mm / 1000.0 / max(1e-9, me.matrix_world.to_scale().x)

            bm = bmesh.new()

            bm.from_mesh(d)

            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)

            bm.to_mesh(d)   # 가중치(정점 그룹)·UV는 그대로 따라온다

            bm.free()

            if p.clean_normals:   # 끄면 합치기만 한다(FBX에 담긴 노멀로 질감을 내는 실사 모델 등)

                with context.temp_override(object=me, active_object=me, selected_objects=[me], selected_editable_objects=[me]):

                    if d.has_custom_normals:

                        bpy.ops.mesh.customdata_custom_splitnormals_clear()

                    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(p.smooth_angle), keep_sharp_edges=True)

            d.update()

            res["verts"][1] += len(d.vertices)

            res["open"][1] += open_edges(d)

        p.clean_result = json.dumps(res)

        p.merged = True

        # 정점 번호가 바뀌어 예전 늘어남 결과는 맞지 않는다

        context.scene.crt_extra.stretch_result = ""

        self.report({'INFO'}, f"정점 {res['verts'][0]:,} → {res['verts'][1]:,}, 열린 모서리 {res['open'][0]:,} → {res['open'][1]:,}")

        return {'FINISHED'}





class CRT_OT_count_open(bpy.types.Operator):

    bl_idname = "crt_rig.count_open_edges"

    bl_label = "열린 모서리 세기"

    bl_description = "면 하나에만 붙은 모서리 수를 센다. 삼각형 수에 가깝거나 많으면 표면이 조각난 신호다"



    def execute(self, context):

        _, meshes = find_rig(context)

        if not meshes:

            return {'CANCELLED'}

        object_mode(context)

        n = sum(open_edges(me.data) for me in meshes)

        v = sum(len(me.data.vertices) for me in meshes)

        p = context.scene.crt_probe

        p.clean_result = json.dumps({"verts": [v, v], "open": [n, n], "count_only": True})

        self.report({'INFO'}, f"열린 모서리 {n:,}개")

        return {'FINISHED'}





# ---------------------------------------------------------------- ② 프레임 뽑기 (키트 형식)



def dominant_groups(obj, d):

    names = [g.name for g in obj.vertex_groups]

    out = []

    for v in d.vertices:

        best = max(v.groups, key=lambda g: g.weight, default=None)

        out.append(names[best.group] if best is not None and best.group < len(names) else "")

    return out





def bone_track(context, arm, act):

    """동작 하나의 뼈 머리 위치(월드)와 부모 기준 회전을 프레임마다 뽑는다."""

    scene = context.scene

    assign_action(arm, act)

    f0, f1 = int(math.floor(act.frame_range[0])), int(math.ceil(act.frame_range[1]))

    bones = {b.name: [] for b in arm.pose.bones}

    rots = {b.name: [] for b in arm.pose.bones}

    for f in range(f0, f1 + 1):

        scene.frame_set(f)

        aw = arm.matrix_world

        for pb in arm.pose.bones:

            bones[pb.name].append([round(x, 6) for x in aw @ pb.head])

            lm = pb.parent.matrix.inverted() @ pb.matrix if pb.parent else pb.matrix

            q = lm.to_quaternion()

            rots[pb.name].append([round(q.w, 6), round(q.x, 6), round(q.y, 6), round(q.z, 6)])

    return bones, rots, (f0, f1)





def eval_world(o, dg):

    ev = o.evaluated_get(dg)

    md = ev.to_mesh()

    co = np.empty(len(md.vertices) * 3, dtype=np.float64)

    md.vertices.foreach_get("co", co)

    mw = np.array(ev.matrix_world)

    return ev, md, co.reshape(-1, 3) @ mw[:3, :3].T + mw[:3, 3]





def dump_clip(context, arm, meshes, act, candidate, loop):

    """지금 장면 그대로(면 줄이기·가중치·뼈 위치 포함) 동작 하나를 키트 JSON으로 뽑는다. 파일은 저장하지 않는다."""

    scene = context.scene

    keep = (scene.frame_current, arm.animation_data.action if arm.animation_data else None, arm.data.pose_position)

    rx = re.compile(EDGE_BONES, re.I)

    try:

        # 바인드 자세의 메시: 면 줄이기가 켜져 있으면 줄인 메시로 잰다(내보낼 메시와 같게)

        arm.data.pose_position = 'REST'

        context.view_layer.update()

        dg = context.evaluated_depsgraph_get()

        tri = n_open = 0

        subset, edges, groups, rest, counts = [], [], {}, [], []

        for mi, o in enumerate(meshes):

            ev, md, wco = eval_world(o, dg)

            tri += sum(len(p.vertices) - 2 for p in md.polygons)

            n_open += open_edges(md)

            counts.append(len(md.vertices))

            dom = dominant_groups(o, md)

            cand = [e.vertices[:] for e in md.edges if rx.search(dom[e.vertices[0]]) and rx.search(dom[e.vertices[1]])]

            step = max(1, len(cand) // max(1, MAX_EDGES // len(meshes)))

            index = {}

            for i, j in cand[::step]:

                for v in (i, j):

                    if (mi, v) not in index:

                        index[(mi, v)] = len(subset)

                        subset.append((mi, v))

                groups.setdefault(dom[i], []).append(len(edges))

                edges.append([index[(mi, i)], index[(mi, j)]])

            stride = max(1, len(md.vertices) // max(1, MAX_VERTS // len(meshes)))

            for v in range(0, len(md.vertices), stride):

                if (mi, v) not in index:

                    index[(mi, v)] = len(subset)

                    subset.append((mi, v))

            for m2, v in subset[len(rest):]:

                rest.append([round(float(x), 6) for x in wco[v]])

            ev.to_mesh_clear()



        arm.data.pose_position = 'POSE'

        assign_action(arm, act)

        f0, f1 = int(math.floor(act.frame_range[0])), int(math.ceil(act.frame_range[1]))

        bones = {b.name: [] for b in arm.pose.bones}

        rots = {b.name: [] for b in arm.pose.bones}

        frames, min_up = [], []

        by_mesh = {}

        for k, (mi, v) in enumerate(subset):

            by_mesh.setdefault(mi, []).append((k, v))

        mesh_ok = True

        for f in range(f0, f1 + 1):

            scene.frame_set(f)

            dg = context.evaluated_depsgraph_get()

            aw = arm.matrix_world

            for pb in arm.pose.bones:

                bones[pb.name].append([round(x, 6) for x in aw @ pb.head])

                lm = pb.parent.matrix.inverted() @ pb.matrix if pb.parent else pb.matrix

                q = lm.to_quaternion()

                rots[pb.name].append([round(q.w, 6), round(q.x, 6), round(q.y, 6), round(q.z, 6)])

            row = [None] * len(subset)

            lo = float("inf")

            for mi, o in enumerate(meshes):

                ev, md, wco = eval_world(o, dg)

                if len(md.vertices) != counts[mi]:

                    mesh_ok = False   # 프레임마다 정점 수가 달라지면 간선 비교를 할 수 없다

                else:

                    for k, v in by_mesh.get(mi, []):

                        row[k] = [round(float(x), 6) for x in wco[v]]

                lo = min(lo, float(wco[:, 2].min()))

                ev.to_mesh_clear()

            frames.append(row)

            min_up.append(round(lo, 6))

    finally:

        scene.frame_set(keep[0])

        if keep[1]:

            assign_action(arm, keep[1])

        arm.data.pose_position = keep[2]



    x = scene.crt_extra

    mesh = {"min_up": min_up}

    if mesh_ok:

        mesh.update(rest=rest, frames=frames, edges=edges, edge_groups=groups)

    return {

        "candidate": candidate,

        "clip": act.get(TAKE_KEY, act.name),

        "fps": scene.render.fps / scene.render.fps_base,

        "loop": loop,

        "up": "z",

        "units": "m",

        "source": bpy.data.filepath or "(저장 안 한 .blend)",

        "bones": bones,

        "rotations": rots,

        "mesh": mesh,

        "stats": {"triangles": tri, "open_edges": n_open},

        "settings": {"decimate": round(x.decimate_ratio, 3) if decimate_mods(meshes) and x.decimate_on else None,

                     "merged": scene.crt_probe.merged,

                     "action": act.name},

    }





def dump_reference(context, arm, act):

    """원본 비교용 복사본(불러올 때 뼈 그대로)에 원본 동작을 걸어 뼈 위치만 뽑는다. 손·발 위치 오차의 기준."""

    g = find_ghost(arm)

    src = bpy.data.actions.get(act.get("crt_src", act.name)) or act

    if not g:

        return None

    keep = g.animation_data.action if g.animation_data else None

    try:

        bones, rots, _ = bone_track(context, g, src)

    finally:

        if keep:

            assign_action(g, keep)

        sync_ghost_action(context, act)

    return {"candidate": "원본", "clip": src.get(TAKE_KEY, src.name), "up": "z", "units": "m",

            "bones": bones, "rotations": rots}





def run_metrics(d, ref):

    m, notes = pm.raw_metrics(d, ref, SimpleNamespace(ground=0.0, contact_eps=0.03))

    # 캐릭터 v6 Idle은 Blender 원시 동작에서 13cm 가라앉는다(기본 자세 발바닥은 0). Unity Humanoid가 발 높이를 다시 맞춘다

    notes.append("바닥 관통·뜸은 Blender 원시 동작 기준. Unity Humanoid 결과와 섞어 비교하지 않음")

    return m, notes





class CRT_OT_dump_frames(bpy.types.Operator):

    bl_idname = "crt_rig.dump_frames"

    bl_label = "프레임 JSON 저장"

    bl_description = ("지금 동작의 프레임별 뼈·정점 위치를 키트 형식 JSON으로 저장한다. "

                      "키트의 probe-metrics.py로 다른 파일과 비교할 수 있다")



    def execute(self, context):

        arm, meshes = find_rig(context)

        act = arm.animation_data.action if arm and arm.animation_data else None

        if not (arm and act):

            self.report({'ERROR'}, "동작을 먼저 고르세요")

            return {'CANCELLED'}

        object_mode(context)

        p = context.scene.crt_probe

        name = p.cand_name.strip() or "frames"

        d = dump_clip(context, arm, meshes, act, name, p.cand_loop)

        path = os.path.join(out_dir(context, "probe"), f"{slug(name)}_{slug(d['clip'])}.json")

        with open(path, "w", encoding="utf-8") as f:

            json.dump(d, f, separators=(",", ":"), ensure_ascii=False)

        p.last_file = path

        self.report({'INFO'}, "저장: " + path)

        return {'FINISHED'}





# ---------------------------------------------------------------- ③ 후보 비교



class CRT_OT_add_candidate(bpy.types.Operator):

    bl_idname = "crt_rig.add_candidate"

    bl_label = "지금 상태를 후보로 저장"

    bl_description = ("지금 동작·면 줄이기·가중치·뼈 위치 그대로 지표를 재서 후보 표에 넣는다. "

                      "후보마다 같은 동작으로 재야 비교가 된다")



    def execute(self, context):

        arm, meshes = find_rig(context)

        act = arm.animation_data.action if arm and arm.animation_data else None

        if not (arm and act):

            self.report({'ERROR'}, "동작을 먼저 고르세요")

            return {'CANCELLED'}

        object_mode(context)

        p = context.scene.crt_probe

        items = candidates(context)

        name = p.cand_name.strip() or "후보 " + chr(ord("A") + len(items))

        d = dump_clip(context, arm, meshes, act, name, p.cand_loop)

        ref = dump_reference(context, arm, act) if p.use_ref else None

        m, notes = run_metrics(d, ref)

        folder = out_dir(context, "probe")

        path = os.path.join(folder, f"{slug(name)}_{slug(d['clip'])}.json")

        with open(path, "w", encoding="utf-8") as f:

            json.dump(d, f, separators=(",", ":"), ensure_ascii=False)

        if ref:

            with open(os.path.join(folder, f"ref_{slug(ref['clip'])}.json"), "w", encoding="utf-8") as f:

                json.dump(ref, f, separators=(",", ":"), ensure_ascii=False)

        clips = {c["clip"] for c in items}

        if clips and d["clip"] not in clips:

            notes.append("다른 후보와 동작이 다름 — 비교 주의")

        items = [c for c in items if c["name"] != name]

        items.append({"name": name, "clip": d["clip"], "metrics": m, "notes": notes, "settings": d["settings"], "file": path})

        save_candidates(context, items)

        p.cand_name = ""

        self.report({'INFO'}, f"{name}: {d['clip']} 지표 {len(m)}개")

        return {'FINISHED'}





class CRT_OT_remove_candidate(bpy.types.Operator):

    bl_idname = "crt_rig.remove_candidate"

    bl_label = "후보 빼기"

    bl_description = "이 후보를 표에서 뺀다(저장한 JSON 파일은 남는다)"

    name: StringProperty()



    def execute(self, context):

        save_candidates(context, [c for c in candidates(context) if c["name"] != self.name])

        return {'FINISHED'}





class CRT_OT_clear_candidates(bpy.types.Operator):

    bl_idname = "crt_rig.clear_candidates"

    bl_label = "후보 모두 비우기"

    bl_description = "후보 표를 비운다(저장한 JSON 파일은 남는다)"



    def execute(self, context):

        save_candidates(context, [])

        return {'FINISHED'}





class CRT_OT_apply_candidate(bpy.types.Operator):

    bl_idname = "crt_rig.apply_candidate"

    bl_label = "이 후보 설정으로"

    bl_description = "이 후보를 잴 때의 면 줄이기 비율과 동작으로 되돌린다(뼈·가중치 편집은 되돌리지 않는다)"

    name: StringProperty()



    def execute(self, context):

        c = next((c for c in candidates(context) if c["name"] == self.name), None)

        if not c:

            return {'CANCELLED'}

        x = context.scene.crt_extra

        st = c.get("settings") or {}

        if st.get("decimate"):

            x.decimate_ratio = st["decimate"]

            x.decimate_on = True

        else:

            x.decimate_on = False

        if st.get("action") and bpy.data.actions.get(st["action"]):

            context.scene.crt_rig.action = st["action"]

            bpy.ops.crt_rig.play_action()

        return {'FINISHED'}





def probe_table(items):

    cols = [(c["name"], c["metrics"], [f"clip {c['clip']}"] + c.get("notes", [])) for c in items]

    return pm.table(cols, pm.THRESHOLDS)





class CRT_OT_save_table(bpy.types.Operator):

    bl_idname = "crt_rig.save_probe_table"

    bl_label = "표 저장(md)"

    bl_description = "후보 지표 표를 probe.md로 저장한다. 키트 probe-metrics.py와 같은 모양이다"



    def execute(self, context):

        items = candidates(context)

        if not items:

            return {'CANCELLED'}

        md, _, _ = probe_table(items)

        lines = ["# Probe 지표 비교", "", md, "", "## 메모"]

        lines += [f"- {c['name']}: " + "; ".join([f"clip {c['clip']}"] + c.get("notes", [])) for c in items]

        lines.append("- 임시 기준은 표시용이다. 채택은 렌더와 함께 사람이 정한다. 수치 하나로 결론 내지 않는다.")

        path = os.path.join(out_dir(context, "probe"), "probe.md")

        with open(path, "w", encoding="utf-8") as f:

            f.write("\n".join(lines) + "\n")

        context.scene.crt_probe.last_file = path

        self.report({'INFO'}, "저장: " + path)

        return {'FINISHED'}





# ---------------------------------------------------------------- 교훈 기록



_lesson_cache = []   # Blender는 동적 목록 문자열을 파이썬이 들고 있어야 한다(안 그러면 한글이 깨짐)





def lesson_items(self, context):

    _lesson_cache[:] = [(c["name"], c["name"], "") for c in candidates(context)] or [("-", "(후보 없음)", "")]

    return _lesson_cache





class CRT_OT_write_lesson(bpy.types.Operator):

    bl_idname = "crt_rig.write_lesson"

    bl_label = "교훈 기록"

    bl_description = "과제·후보·지표 표·채택 이유를 lessons/날짜-과제.md로 남긴다(키트 교훈 기록 형식)"



    def execute(self, context):

        p = context.scene.crt_probe

        items = candidates(context)

        if not items or not p.lesson_task.strip():

            self.report({'ERROR'}, "후보를 저장하고 과제를 적으세요")

            return {'CANCELLED'}

        today = datetime.date.today().isoformat()

        md, _, _ = probe_table(items)

        cand = "\n".join(f"| {c['name']} | {c['clip']} | 면 줄이기 {c['settings'].get('decimate') or '없음'}, "

                         f"정점 합침 {'예' if c['settings'].get('merged') else '아니오'} |" for c in items)

        text = f"""# {today} {p.lesson_task.strip()}



| 항목 | 내용 |

|---|---|

| 날짜 | {today} |

| 과제 | {p.lesson_task.strip()} |

| 채택 | {p.lesson_pick} |

| 이유 | {p.lesson_reason.strip() or '[적을 것]'} |

| 적용 범위 | {p.lesson_scope.strip() or '[적을 것]'} |

| 반례 | [적을 것] |

| 검사 통과 / 외형 승인 | 자동 지표만 잼. 사람의 외형 승인은 따로 받음 |



## 후보



| 후보 | 동작 | 다른 점 |

|---|---|---|

{cand}



## 수치 (Blender 캐릭터 리그 도구, 같은 장면에서 잼)



{md}



- 임시 기준은 표시용이다. 수치 하나로 결론 내지 않는다.

"""

        path = os.path.join(out_dir(context, "lessons"), f"{today}-{slug(p.lesson_task)}.md")

        with open(path, "w", encoding="utf-8") as f:

            f.write(text)

        p.last_file = path

        self.report({'INFO'}, "저장: " + path)

        return {'FINISHED'}





class CRT_OT_open_folder(bpy.types.Operator):

    bl_idname = "crt_rig.open_probe_folder"

    bl_label = "폴더 열기"

    bl_description = "후보 JSON·표·교훈을 저장한 폴더를 연다"



    def execute(self, context):

        p = context.scene.crt_probe

        path = os.path.dirname(p.last_file) if p.last_file else out_dir(context, "probe")

        bpy.ops.wm.path_open(filepath=path)

        return {'FINISHED'}





# ---------------------------------------------------------------- 패널



class _Sub:

    bl_space_type = 'VIEW_3D'

    bl_region_type = 'UI'

    bl_category = "Character Rig"

    bl_parent_id = "CRT_PT_main"

    bl_options = {'DEFAULT_CLOSED'}



    @classmethod

    def poll(cls, context):

        return find_rig(context)[0] is not None





class CRT_PT_clean(_Sub, bpy.types.Panel):

    bl_label = "5. 메시 정리 (합치기·노멀)"



    @classmethod

    def poll(cls, context):

        from .hand import target_rig

        return find_rig(context)[0] is not None or bool(target_rig(context)[1])



    def draw(self, context):

        p = context.scene.crt_probe

        col = self.layout.column()

        col.label(text="순서: 정점 합치기 → 노멀 다시 → 면 줄이기(아래)", icon='INFO')

        row = col.row(align=True)

        row.prop(p, "merge_mm")

        row.prop(p, "smooth_angle")

        col.prop(p, "clean_normals")

        col.operator(CRT_OT_clean_mesh.bl_idname, icon='AUTOMERGE_ON')

        col.operator(CRT_OT_count_open.bl_idname, icon='MESH_DATA')

        if p.clean_result:

            r = json.loads(p.clean_result)

            box = col.box()

            if r.get("count_only"):

                box.label(text=f"열린 모서리 {r['open'][1]:,}개 · 정점 {r['verts'][1]:,}")

            else:

                box.label(text=f"정점 {r['verts'][0]:,} → {r['verts'][1]:,}")

                box.label(text=f"열린 모서리 {r['open'][0]:,} → {r['open'][1]:,}",

                          icon='CHECKMARK' if r['open'][1] < r['open'][0] else 'INFO')

            box.label(text="열린 모서리가 많으면 줄일 때 깨지고 실선이 보인다")





class CRT_PT_probe(_Sub, bpy.types.Panel):

    bl_label = "5+. 후보 비교·교훈"



    def draw(self, context):

        p = context.scene.crt_probe

        col = self.layout.column()

        col.label(text="설정을 바꿔 가며 같은 동작으로 2~3개 저장", icon='INFO')

        col.prop(p, "cand_name", text="이름")

        row = col.row(align=True)

        row.prop(p, "cand_loop")

        row.prop(p, "use_ref")

        col.operator(CRT_OT_add_candidate.bl_idname, icon='ADD')

        items = candidates(context)

        if items:

            box = col.box()

            grid = box.grid_flow(row_major=True, columns=len(items) + 1, even_columns=False, align=True)

            grid.label(text="지표")

            for c in items:

                grid.label(text=c["name"])

            used = [k for k in METRIC_ROWS if any(k in c["metrics"] for c in items)]

            for k in used:

                grid.label(text=SHORT.get(k, pm.THRESHOLDS[k][0]))

                for c in items:

                    v = c["metrics"].get(k)

                    over = pm.flag(k, v, pm.THRESHOLDS)

                    grid.label(text=pm.fmt(v), icon='ERROR' if over else 'NONE')

            box.label(text="동작: " + ", ".join(sorted({c["clip"] for c in items})))

            for c in items:

                row = box.row(align=True)

                row.label(text=c["name"])

                row.operator(CRT_OT_apply_candidate.bl_idname, text="이 설정으로", icon='LOOP_BACK').name = c["name"]

                row.operator(CRT_OT_remove_candidate.bl_idname, text="", icon='X').name = c["name"]

                for n in c.get("notes", [])[:2]:

                    box.label(text="   " + n)

            box.label(text="경고 표시 = 키트 임시 기준 초과. 판정 아님, 화면과 같이 볼 것")

            row = box.row(align=True)

            row.operator(CRT_OT_save_table.bl_idname, icon='TEXT')

            row.operator(CRT_OT_clear_candidates.bl_idname, icon='TRASH')



        col.separator()

        col.label(text="교훈 기록", icon='BOOKMARKS')

        col.prop(p, "lesson_task", text="과제")

        col.prop(p, "lesson_pick", text="채택")

        col.prop(p, "lesson_reason", text="이유")

        col.prop(p, "lesson_scope", text="적용 범위")

        col.operator(CRT_OT_write_lesson.bl_idname, icon='FILE_NEW')



        col.separator()

        col.label(text="프레임 JSON (키트 probe-metrics.py용)", icon='EXPORT')

        row = col.row(align=True)

        row.operator(CRT_OT_dump_frames.bl_idname, icon='FILE')

        row.operator(CRT_OT_open_folder.bl_idname, icon='FILE_FOLDER')

        if p.last_file:

            col.label(text="마지막: " + os.path.basename(p.last_file))





class CRT_ProbeSettings(bpy.types.PropertyGroup):

    merge_mm: FloatProperty(name="합칠 거리(mm)", default=0.1, min=0.001, max=10.0, precision=3,

                            description="이 거리 안의 정점을 하나로 합친다. 가이드 기본 1e-4m = 0.1mm")

    clean_normals: BoolProperty(name="노멀도 다시", default=True,

                                description="끄면 정점만 합치고 노멀은 그대로 둔다. FBX 노멀로 질감을 내는 모델은 끈다")

    smooth_angle: FloatProperty(name="매끈 각도(°)", default=30.0, min=1.0, max=180.0,

                                description="이 각도보다 꺾인 모서리만 각지게 남긴다. 캐릭터·소품 30°, 구조물 35°")

    clean_result: StringProperty(default="")

    candidates: StringProperty(default="")

    cand_name: StringProperty(name="후보 이름", default="", description="비우면 후보 A, B, C… 로 붙는다")

    cand_loop: BoolProperty(name="반복 동작", default=False, description="켜면 처음·끝 프레임의 이음새도 잰다")

    use_ref: BoolProperty(name="원본과 손·발 비교", default=True,

                          description="원본 비교용 복사본에 원본 동작을 걸어 손·발 위치 오차를 잰다")

    lesson_task: StringProperty(name="과제", default="", description="무엇을 정하려 했나. 파일 이름에도 쓴다")

    lesson_pick: EnumProperty(name="채택", items=lesson_items)

    lesson_reason: StringProperty(name="이유", default="")

    lesson_scope: StringProperty(name="적용 범위", default="캐릭터 v6 리그")

    last_file: StringProperty(default="")

    merged: BoolProperty(default=False)





classes = (CRT_ProbeSettings, CRT_OT_clean_mesh, CRT_OT_count_open, CRT_OT_dump_frames, CRT_OT_add_candidate,

           CRT_OT_remove_candidate, CRT_OT_clear_candidates, CRT_OT_apply_candidate, CRT_OT_save_table,

           CRT_OT_write_lesson, CRT_OT_open_folder)

panels = (CRT_PT_clean, CRT_PT_probe)





def register():

    for c in classes:

        bpy.utils.register_class(c)

    bpy.types.Scene.crt_probe = bpy.props.PointerProperty(type=CRT_ProbeSettings)





def unregister():

    del bpy.types.Scene.crt_probe

    for c in reversed(classes):

        bpy.utils.unregister_class(c)
