# 캐릭터 리그 도구 추가 기능: 늘어나는 곳 찾기·정리, 면 수 줄이기, 동작 편집 도구.

# 기본 기능(__init__.py)의 find_rig·assign_action 등을 그대로 쓴다.

import json



import bpy

import numpy as np

from bpy.props import BoolProperty, EnumProperty, FloatProperty, IntProperty, StringProperty

from mathutils import Quaternion, Vector

from mathutils.kdtree import KDTree



from . import (TAKE_KEY, assign_action, find_ghost, find_rig, rig_actions, sync_ghost_action, view3d_override)



STRETCH_ATTR = "CRT_늘어남"

DECIMATE_MOD = "CRT_면줄이기"

STRETCH_WARN = 1.8   # 변 길이가 이 배수를 넘으면 노랑

STRETCH_BAD = 2.5    # 이 배수를 넘으면 빨강, "심한 곳"으로 센다





# ---------------------------------------------------------------- 공용



def action_fcurves(act):

    """Blender 4.4+ 슬롯 동작과 이전 동작 모두에서 F-커브를 돌려준다."""

    layers = getattr(act, "layers", None)

    if layers:

        for layer in layers:

            for strip in layer.strips:

                for bag in strip.channelbags:

                    yield from bag.fcurves

    else:

        yield from getattr(act, "fcurves", [])





def decimate_mods(meshes):

    return [m for me in meshes for m in me.modifiers if m.name == DECIMATE_MOD]





def triangle_count(obj, evaluated):

    if not evaluated:

        return sum(len(p.vertices) - 2 for p in obj.data.polygons)

    dg = bpy.context.evaluated_depsgraph_get()

    ev = obj.evaluated_get(dg)

    md = ev.to_mesh()

    n = sum(len(p.vertices) - 2 for p in md.polygons)

    ev.to_mesh_clear()

    return n





def bone_of_vertex(me, vi):

    v = me.data.vertices[vi]

    if not v.groups:

        return "-"

    g = max(v.groups, key=lambda g: g.weight)

    return me.vertex_groups[g.group].name





def color_for(r):

    if r <= 1.2:

        return (0.25, 0.75, 0.35, 1.0)

    if r <= STRETCH_WARN:

        t = (r - 1.2) / (STRETCH_WARN - 1.2)

        return (0.25 + 0.75 * t, 0.75 + 0.15 * t, 0.35 - 0.25 * t, 1.0)

    t = min(1.0, (r - STRETCH_WARN) / (STRETCH_BAD - STRETCH_WARN))

    return (1.0, 0.9 - 0.8 * t, 0.1, 1.0)





def scan_stretch(context, arm, me, acts, samples):

    """동작마다 고르게 뽑은 프레임에서 변 길이가 기본 자세 대비 몇 배 늘어나는지 잰다.

    돌려주는 값: 정점별 최대 배수, 심한 변 수, 동작별 가장 심한 장면 목록."""

    d = me.data

    nv, ne = len(d.vertices), len(d.edges)

    ev_idx = np.empty(ne * 2, dtype=np.int64)

    d.edges.foreach_get("vertices", ev_idx)

    ev_idx = ev_idx.reshape(-1, 2)

    rest = np.empty(nv * 3, dtype=np.float64)

    d.vertices.foreach_get("co", rest)

    rest = rest.reshape(-1, 3)

    rl = np.linalg.norm(rest[ev_idx[:, 0]] - rest[ev_idx[:, 1]], axis=1)

    # 아주 짧은 변은 조금만 늘어나도 배수가 커진다. 보통 변 길이의 절반보다 짧으면 그 길이로 나눈다.

    den = np.maximum(rl, 0.5 * float(np.median(rl)))

    valid = rl > 1e-9

    vmax = np.ones(nv)

    bad_total = 0

    worst = []

    scene = context.scene

    keep = (scene.frame_current, arm.animation_data.action if arm.animation_data else None, arm.data.pose_position)

    mods = decimate_mods([me])

    mod_state = [(m, m.show_viewport) for m in mods]

    for m in mods:

        m.show_viewport = False  # 정점 수가 바뀌면 비교할 수 없다

    try:

        arm.data.pose_position = 'POSE'

        dg = context.evaluated_depsgraph_get()

        for act in acts:

            assign_action(arm, act)

            f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])

            step = max(1, (f1 - f0) // max(1, samples))

            best = (0.0, f0, 0)

            for f in range(f0, f1 + 1, step):

                scene.frame_set(f)

                ev = me.evaluated_get(dg)

                md = ev.to_mesh()

                co = np.empty(nv * 3, dtype=np.float64)

                md.vertices.foreach_get("co", co)

                ev.to_mesh_clear()

                co = co.reshape(-1, 3)

                r = np.ones(ne)

                r[valid] = 1.0 + (np.linalg.norm(co[ev_idx[valid, 0]] - co[ev_idx[valid, 1]], axis=1) - rl[valid]) / den[valid]

                np.maximum.at(vmax, ev_idx[:, 0], r)

                np.maximum.at(vmax, ev_idx[:, 1], r)

                bad_total += int((r > STRETCH_BAD).sum())

                i = int(r.argmax())

                if r[i] > best[0]:

                    best = (float(r[i]), f, int(ev_idx[i, 0]))

            worst.append({"action": act.name, "take": act.get(TAKE_KEY, act.name), "frame": best[1],

                          "ratio": round(best[0], 2), "vertex": best[2], "bone": bone_of_vertex(me, best[2])})

    finally:

        for m, show in mod_state:

            m.show_viewport = show

        scene.frame_set(keep[0])

        if keep[1]:

            assign_action(arm, keep[1])

        arm.data.pose_position = keep[2]

    worst.sort(key=lambda w: -w["ratio"])

    return vmax, bad_total, worst





def write_heat(me, vmax):

    d = me.data

    attr = d.color_attributes.get(STRETCH_ATTR) or d.color_attributes.new(STRETCH_ATTR, 'FLOAT_COLOR', 'POINT')

    cols = np.array([color_for(r) for r in vmax], dtype=np.float32).ravel()

    attr.data.foreach_set("color", cols)

    d.color_attributes.active_color = attr

    d.update()





def set_heat_view(context, on):

    if not context.window:

        return

    for area in context.window.screen.areas:

        if area.type == 'VIEW_3D':

            sh = area.spaces.active.shading

            if sh.type not in {'SOLID'}:

                sh.type = 'SOLID'

            sh.color_type = 'VERTEX' if on else 'MATERIAL'

            area.tag_redraw()





def selected_vertices(me):

    return [v.index for v in me.data.vertices if v.select]





def mesh_adjacency(me):

    adj = [[] for _ in me.data.vertices]

    for e in me.data.edges:

        a, b = e.vertices

        adj[a].append(b)

        adj[b].append(a)

    return adj





def read_weights(me, bone_names):

    gi = {g.index: g.name for g in me.vertex_groups}

    return [{gi[g.group]: g.weight for g in v.groups if g.weight > 0 and gi[g.group] in bone_names} for v in me.data.vertices]





def write_vertex(me, vi, w):

    for g in list(me.data.vertices[vi].groups):

        me.vertex_groups[g.group].remove([vi])

    for n, x in w.items():

        (me.vertex_groups.get(n) or me.vertex_groups.new(name=n)).add([vi], x, 'REPLACE')





def normalized_top(w, limit):

    k = dict(sorted(w.items(), key=lambda kv: -kv[1])[:limit])

    t = sum(k.values())

    return {n: x / t for n, x in k.items()} if t > 0 else w





def seg_dist(p, a, b):

    ab = b - a

    t = 0.0 if ab.length_squared == 0 else max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared))

    return (p - (a + ab * t)).length





def stretch_state(context):

    s = context.scene.crt_extra

    return json.loads(s.stretch_result) if s.stretch_result else None





def run_scan(context, arm, me):

    s = context.scene.crt_extra

    acts = rig_actions(arm) if s.scan_scope == 'ALL' else [a for a in [arm.animation_data.action] if a]

    vmax, bad, worst = scan_stretch(context, arm, me, acts, s.scan_samples)

    write_heat(me, vmax)

    prev = stretch_state(context)

    s.stretch_result = json.dumps({"bad": bad, "max": round(float(vmax.max()), 2), "worst": worst[:10],

                                   "before": prev["bad"] if prev else None,

                                   "actions": [a.name for a in acts]}, ensure_ascii=False)

    return vmax, bad





# ---------------------------------------------------------------- 늘어나는 곳 찾기·정리



class CRT_OT_scan_stretch(bpy.types.Operator):

    bl_idname = "crt_rig.scan_stretch"

    bl_label = "늘어나는 곳 찾기"

    bl_description = "동작을 훑어 메시가 많이 늘어나는 곳을 색으로 칠한다. 초록 = 괜찮음, 노랑 = 1.8배, 빨강 = 2.5배 넘게 늘어남"

    bl_options = {'REGISTER'}



    def execute(self, context):

        arm, meshes = find_rig(context)

        if not meshes:

            return {'CANCELLED'}

        if context.mode != 'OBJECT':

            bpy.ops.object.mode_set(mode='OBJECT')

        vmax, bad = run_scan(context, arm, meshes[0])

        context.scene.crt_extra.heat_view = True

        self.report({'INFO'}, f"심하게 늘어난 변 {bad}개, 최대 {vmax.max():.1f}배")

        return {'FINISHED'}





class CRT_OT_goto_stretch(bpy.types.Operator):

    bl_idname = "crt_rig.goto_stretch"

    bl_label = "이 장면 보기"

    bl_description = "가장 심하게 늘어나는 동작·프레임으로 가서 그 주변 정점을 선택한다"

    index: IntProperty()



    def execute(self, context):

        arm, meshes = find_rig(context)

        st = stretch_state(context)

        if not (meshes and st) or self.index >= len(st["worst"]):

            return {'CANCELLED'}

        w = st["worst"][self.index]

        act = bpy.data.actions.get(w["action"])

        if context.mode != 'OBJECT':

            bpy.ops.object.mode_set(mode='OBJECT')

        if act:

            context.scene.crt_rig.action = act.name

            bpy.ops.crt_rig.play_action()

        context.scene.frame_set(w["frame"])

        me = meshes[0]

        select_hot_region(me, w["vertex"], context.scene.crt_extra.region_cm)

        self.report({'INFO'}, f"{w['take']} {w['frame']}프레임 · {w['bone']} 주변 · {w['ratio']}배")

        return {'FINISHED'}





def select_hot_region(me, center, radius_cm):

    """center 정점에서 radius_cm 안의 빨강·노랑 정점을 선택한다."""

    d = me.data

    attr = d.color_attributes.get(STRETCH_ATTR)

    to_cm = me.matrix_world.to_scale().x * 100.0

    c = d.vertices[center].co

    for v in d.vertices:

        hot = True

        if attr:

            col = attr.data[v.index].color

            hot = col[1] < 0.85 or col[0] > 0.9  # 노랑·빨강

        v.select = hot and (v.co - c).length * to_cm <= radius_cm

    d.update()





class CRT_OT_select_stretched(bpy.types.Operator):

    bl_idname = "crt_rig.select_stretched"

    bl_label = "늘어난 정점 모두 선택"

    bl_description = "마지막 검사에서 노랑·빨강으로 칠해진 정점을 모두 선택한다"



    def execute(self, context):

        _, meshes = find_rig(context)

        if not meshes:

            return {'CANCELLED'}

        if context.mode != 'OBJECT':

            bpy.ops.object.mode_set(mode='OBJECT')

        d = meshes[0].data

        attr = d.color_attributes.get(STRETCH_ATTR)

        if not attr:

            self.report({'WARNING'}, "먼저 [늘어나는 곳 찾기]를 누르세요")

            return {'CANCELLED'}

        n = 0

        for v in d.vertices:

            col = attr.data[v.index].color

            v.select = col[1] < 0.85 or col[0] > 0.9

            n += v.select

        d.update()

        self.report({'INFO'}, f"정점 {n}개를 선택함")

        return {'FINISHED'}





class CRT_OT_fix_region(bpy.types.Operator):

    bl_idname = "crt_rig.fix_region"

    bl_label = "선택 부위 가중치 정리"

    bl_description = "선택한 정점에서 멀리 있는 뼈의 가중치를 빼고 이웃과 부드럽게 맞춘다. 끝나면 다시 검사해 전후를 보여 준다"

    bl_options = {'REGISTER', 'UNDO'}



    def execute(self, context):

        arm, meshes = find_rig(context)

        if not meshes:

            return {'CANCELLED'}

        prev_mode = context.mode

        if prev_mode != 'OBJECT':

            bpy.ops.object.mode_set(mode='OBJECT')

        s, x = context.scene.crt_rig, context.scene.crt_extra

        me = meshes[0]

        sel = selected_vertices(me)

        if not sel:

            self.report({'WARNING'}, "정리할 정점을 먼저 선택하세요 ([이 장면 보기] 또는 [늘어난 정점 모두 선택])")

            return {'CANCELLED'}

        bones = {b.name: b for b in arm.data.bones if me.vertex_groups.get(b.name) or b.use_deform}

        names = set(bones)

        weights = read_weights(me, names)

        backup = {vi: dict(weights[vi]) for vi in sel}

        allowed = {vi: set(weights[vi]) or set(names) for vi in sel}

        if x.fix_mode == 'PRUNE':

            # 정점에서 가장 가까운 뼈와 그 부모·자식만 남긴다. 몸통이 큰 캐릭터는 배가 허벅지에 붙을 수 있어 결과를 꼭 확인한다.

            seg = {n: (arm.matrix_world @ b.head_local, arm.matrix_world @ b.tail_local) for n, b in bones.items()}

            neigh = {n: {n} | ({b.parent.name} if b.parent else set()) | {c.name for c in b.children} for n, b in bones.items()}

            mw = me.matrix_world

            for vi in sel:

                if not weights[vi]:

                    continue

                p = mw @ me.data.vertices[vi].co

                dist = {n: seg_dist(p, *seg[n]) * 100.0 for n in weights[vi]}

                near = min(dist, key=dist.get)

                ok = {n for n, dd in dist.items() if n in neigh[near] and dd <= dist[near] * x.fix_reach + 2.0}

                allowed[vi] = ok or {near}

                weights[vi] = normalized_top({n: w for n, w in weights[vi].items() if n in allowed[vi]} or {near: 1.0},

                                             s.max_influence)

        adj = mesh_adjacency(me)

        for _ in range(x.fix_smooth):

            nxt = {}

            for vi in sel:

                avg = {}

                for j in adj[vi]:

                    for n, w in weights[j].items():

                        avg[n] = avg.get(n, 0.0) + w / len(adj[vi])

                keys = allowed[vi] if x.fix_mode == 'PRUNE' else set(weights[vi]) | set(avg)

                mix = {n: 0.5 * weights[vi].get(n, 0.0) + 0.5 * avg.get(n, 0.0) for n in keys}

                mix = {n: w for n, w in mix.items() if w > 0.01}

                nxt[vi] = normalized_top(mix or weights[vi], s.max_influence)

            for vi, w in nxt.items():

                weights[vi] = w

        for vi in sel:

            write_vertex(me, vi, weights[vi])

        me.data.update()

        before = stretch_state(context)

        _, bad = run_scan(context, arm, me)

        reverted = False

        if x.fix_guard and before and bad > before["bad"]:

            for vi, w in backup.items():

                write_vertex(me, vi, w)

            me.data.update()

            _, bad2 = run_scan(context, arm, me)

            st = stretch_state(context)

            st["before"] = None

            st["note"] = f"나빠져서 되돌림 ({before['bad']} → {bad})"

            context.scene.crt_extra.stretch_result = json.dumps(st, ensure_ascii=False)

            reverted = True

        if prev_mode == 'PAINT_WEIGHT':

            context.view_layer.objects.active = me

            bpy.ops.object.mode_set(mode='WEIGHT_PAINT')

        if reverted:

            self.report({'WARNING'}, f"정리하니 더 늘어나서 되돌렸습니다 ({before['bad']} → {bad}). 손으로 칠해 보세요")

        else:

            self.report({'INFO'}, f"정점 {len(sel)}개 정리 · 심하게 늘어난 변 {before['bad'] if before else '?'} → {bad}")

        return {'FINISHED'}





class CRT_OT_restore_region(bpy.types.Operator):

    bl_idname = "crt_rig.restore_region"

    bl_label = "선택 부위 원래 가중치로"

    bl_description = "선택한 정점의 가중치를 불러올 때 값(원본 비교용 복사본)으로 되돌린다"

    bl_options = {'REGISTER', 'UNDO'}



    def execute(self, context):

        arm, meshes = find_rig(context)

        g = find_ghost(arm) if arm else None

        if not (meshes and g and g.children):

            return {'CANCELLED'}

        if context.mode != 'OBJECT':

            bpy.ops.object.mode_set(mode='OBJECT')

        me, src = meshes[0], g.children[0]

        # 정점을 합치면 수가 같아도 번호 순서가 바뀔 수 있다(probe.CRT_OT_clean_mesh가 merged를 켬)

        merged = getattr(getattr(context.scene, "crt_probe", None), "merged", False)

        if merged or len(me.data.vertices) != len(src.data.vertices):

            self.report({'ERROR'}, "정점 합치기 뒤라 원본과 정점 번호가 다릅니다. Ctrl+Z로 되돌리세요")

            return {'CANCELLED'}

        names = {b.name for b in arm.data.bones}

        orig = read_weights(src, names)

        sel = selected_vertices(me)

        for vi in sel:

            write_vertex(me, vi, orig[vi])

        me.data.update()

        self.report({'INFO'}, f"정점 {len(sel)}개를 원래 가중치로 되돌림")

        return {'FINISHED'}





def heat_view_update(self, context):

    set_heat_view(context, self.heat_view)





# ---------------------------------------------------------------- 면 수 줄이기



def decimate_update(self, context):

    _, meshes = find_rig(context)

    for m in decimate_mods(meshes):

        m.ratio = self.decimate_ratio

        m.use_symmetry = self.decimate_symmetry

        m.symmetry_axis = 'X'

        m.show_viewport = m.show_render = self.decimate_on





def ensure_decimate(context):

    _, meshes = find_rig(context)

    x = context.scene.crt_extra

    for me in meshes:

        mod = me.modifiers.get(DECIMATE_MOD)

        if not mod:

            mod = me.modifiers.new(DECIMATE_MOD, 'DECIMATE')

            mod.decimate_type = 'COLLAPSE'

            # 줄인 뒤 가중치로 움직이도록 Armature보다 앞에 둔다.

            with context.temp_override(object=me, active_object=me):

                bpy.ops.object.modifier_move_to_index(modifier=DECIMATE_MOD, index=0)

    decimate_update(x, context)





def decimate_on_update(self, context):

    if self.decimate_on:

        ensure_decimate(context)

    else:

        decimate_update(self, context)





class CRT_OT_decimate_preset(bpy.types.Operator):

    bl_idname = "crt_rig.decimate_preset"

    bl_label = "비율"

    bl_description = "면 수 줄이기 비율을 바로 고른다"

    ratio: FloatProperty()



    def execute(self, context):

        x = context.scene.crt_extra

        x.decimate_ratio = self.ratio

        if not x.decimate_on:

            x.decimate_on = True

        return {'FINISHED'}





# ---------------------------------------------------------------- 동작 편집 도구



def current_action(context):

    arm, _ = find_rig(context)

    act = arm.animation_data.action if arm and arm.animation_data else None

    return arm, act





def require_copy(op, act):

    if not act:

        op.report({'WARNING'}, "동작이 걸려 있지 않습니다")

        return False

    if not act.get("crt_copy"):

        op.report({'WARNING'}, "원본 동작은 고치지 않습니다. 먼저 [편집본 만들기]를 누르세요")

        return False

    return True





def pose_bone_selected(pb):

    # Blender 5부터 선택 상태가 PoseBone에 있다. 이전 버전은 Bone에 있다.

    return pb.select if hasattr(pb, "select") else pb.bone.select





def selected_pose_bones(context, arm):

    sel = [pb for pb in arm.pose.bones if pose_bone_selected(pb)]

    return sel or list(arm.pose.bones)





def key_bone(pb, frame):

    rot = {"QUATERNION": "rotation_quaternion", "AXIS_ANGLE": "rotation_axis_angle"}.get(pb.rotation_mode, "rotation_euler")

    pb.keyframe_insert(rot, frame=frame)

    if not pb.bone.use_connect:

        pb.keyframe_insert("location", frame=frame)





class CRT_OT_key_jump(bpy.types.Operator):

    bl_idname = "crt_rig.key_jump"

    bl_label = "키 이동"

    bl_description = "이전·다음 키 프레임으로 이동한다"

    next: BoolProperty(default=True)



    def execute(self, context):

        ov = view3d_override(context)

        if ov:

            with ov:

                bpy.ops.screen.keyframe_jump(next=self.next)

        return {'FINISHED'}





class CRT_OT_key_insert(bpy.types.Operator):

    bl_idname = "crt_rig.key_insert"

    bl_label = "키 넣기"

    bl_description = "선택한 뼈(없으면 전체)의 지금 자세를 이 프레임에 키로 넣는다"

    bl_options = {'REGISTER', 'UNDO'}



    def execute(self, context):

        arm, act = current_action(context)

        if not require_copy(self, act):

            return {'CANCELLED'}

        f = context.scene.frame_current

        bones = selected_pose_bones(context, arm)

        for pb in bones:

            key_bone(pb, f)

        self.report({'INFO'}, f"{f}프레임에 뼈 {len(bones)}개 키를 넣음")

        return {'FINISHED'}





class CRT_OT_key_delete(bpy.types.Operator):

    bl_idname = "crt_rig.key_delete"

    bl_label = "이 프레임 키 지우기"

    bl_description = "선택한 뼈(없으면 전체)의 이 프레임 키를 지운다. 앞뒤 키 사이로 다시 부드럽게 이어진다"

    bl_options = {'REGISTER', 'UNDO'}



    def execute(self, context):

        arm, act = current_action(context)

        if not require_copy(self, act):

            return {'CANCELLED'}

        f = context.scene.frame_current

        names = {pb.name for pb in selected_pose_bones(context, arm)}

        n = 0

        for fc in action_fcurves(act):

            if not fc.data_path.startswith("pose.bones"):

                continue

            if fc.data_path.split('"')[1] not in names:

                continue

            for kp in list(fc.keyframe_points):

                if abs(kp.co.x - f) < 0.5:

                    fc.keyframe_points.remove(kp)

                    n += 1

        context.scene.frame_set(f)

        self.report({'INFO'}, f"키 {n}개를 지움")

        return {'FINISHED'}





class CRT_OT_pose_mirror(bpy.types.Operator):

    bl_idname = "crt_rig.pose_mirror"

    bl_label = "좌우 반전 붙여넣기"

    bl_description = "선택한 뼈의 자세를 반대쪽 뼈에 거울처럼 옮기고 키를 넣는다 (왼팔 자세 → 오른팔)"

    bl_options = {'REGISTER', 'UNDO'}



    def execute(self, context):

        arm, act = current_action(context)

        from .general import mirror_axis
        if arm and mirror_axis(arm, context) != 0:
            self.report({'WARNING'}, 'Pose mirror supports X-axis rigs only; edit Y/Z poses manually')
            return {'CANCELLED'}
        if not require_copy(self, act):

            return {'CANCELLED'}

        if context.mode != 'POSE':

            context.view_layer.objects.active = arm

            bpy.ops.object.mode_set(mode='POSE')

        with context.temp_override(object=arm, active_object=arm):

            bpy.ops.pose.copy()

            bpy.ops.pose.paste(flipped=True)

        f = context.scene.frame_current

        from . import mirror_name

        for pb in [pb for pb in arm.pose.bones if pose_bone_selected(pb)]:

            other = arm.pose.bones.get(mirror_name(pb.name) or pb.name)

            if other:

                key_bone(other, f)

        return {'FINISHED'}





import re

def bone_role(name):
    name = name.split(':')[-1].lower()
    name = re.sub(r'^(def[._-]|mixamorig|left|right|[lr][._-])', '', name)
    name = re.sub(r'[._-][lr]$', '', name)
    return re.sub(r'[._ -]|[0-9]+$', '', name)

SHOULDER = {'shoulder','clavicle','arm','upperarm'}
SPINE = {'spine','chest','upperchest'}
SOFTEN_GROUPS = {
    'UPPER': ('팔·어깨·허리', SHOULDER | SPINE),
    'ARMS': ('팔 전체', SHOULDER | {'forearm','lowerarm','hand'}),
    'SPINE': ('허리·목', SPINE | {'neck','head'}),
    'LEGS': ('다리', {'upleg','upperleg','thigh','leg','lowerleg','shin','calf','foot'}),
    'ALL': ('전체(골반 이동 제외)', None),
}


class CRT_OT_soften(bpy.types.Operator):

    bl_idname = "crt_rig.soften"

    bl_label = "동작 세기 적용"

    bl_description = "고른 뼈의 회전을 기본 자세 쪽으로 줄인다. 70% = 원래 움직임의 70%만 돈다. 과한 동작에서 메시가 늘어나는 것을 줄인다"

    bl_options = {'REGISTER', 'UNDO'}



    def execute(self, context):

        arm, act = current_action(context)

        if not require_copy(self, act):

            return {'CANCELLED'}

        x = context.scene.crt_extra

        k = x.soften_pct / 100.0

        if x.soften_target == 'SELECTED':

            bones = {pb.name for pb in arm.pose.bones if pose_bone_selected(pb)}

            if not bones:

                self.report({'WARNING'}, "뼈를 먼저 선택하세요 (포즈 모드에서 클릭)")

                return {'CANCELLED'}

        else:

            roles = SOFTEN_GROUPS[x.soften_target][1]
            bones = {pb.name for pb in arm.pose.bones if not roles or bone_role(pb.name) in roles}
            if not bones:
                self.report({'WARNING'}, '해당하는 뼈가 없습니다. 직접 선택하세요')
                return {'CANCELLED'}

        quat, other = {}, []

        for fc in action_fcurves(act):

            if not fc.data_path.startswith("pose.bones"):

                continue

            b = fc.data_path.split('"')[1]

            if b not in bones:

                continue

            if fc.data_path.endswith("rotation_quaternion"):

                quat.setdefault(b, [None] * 4)[fc.array_index] = fc

            elif fc.data_path.endswith(("rotation_euler", "location")) and not (bone_role(b) in {"hips","pelvis","root"} and fc.data_path.endswith("location")):

                other.append(fc)  # 골반 이동은 걷기·점프 높이라 그대로 둔다

        for b, fcs in quat.items():

            if None in fcs:

                continue

            frames = sorted({kp.co.x for fc in fcs for kp in fc.keyframe_points})

            vals = {f: Quaternion([fc.evaluate(f) for fc in fcs]) for f in frames}

            for f, q in vals.items():

                q2 = Quaternion().slerp(q, k)  # 기본 자세(회전 없음)에서 q까지의 k만큼

                for i, fc in enumerate(fcs):

                    fc.keyframe_points.insert(f, q2[i], options={'REPLACE', 'FAST'})

            for fc in fcs:

                fc.update()

        for fc in other:

            for kp in fc.keyframe_points:

                for attr in ("co", "handle_left", "handle_right"):

                    p = getattr(kp, attr)

                    p.y *= k

            fc.update()

        context.scene.frame_set(context.scene.frame_current)

        msg = f"뼈 {len(quat) + len({f.data_path for f in other})}개를 {x.soften_pct}% 세기로 줄임"

        if stretch_state(context):

            before = stretch_state(context)["bad"]

            x.scan_scope = 'CURRENT'

            _, bad = run_scan(context, arm, find_rig(context)[1][0])

            msg += f" · 심하게 늘어난 변 {before} → {bad} (지금 동작)"

        self.report({'INFO'}, msg)

        return {'FINISHED'}





class CRT_OT_loop_close(bpy.types.Operator):

    bl_idname = "crt_rig.loop_close"

    bl_label = "반복 끝 맞추기"

    bl_description = "마지막 프레임 자세를 첫 프레임과 같게 만들어 반복할 때 튀지 않게 한다 (대기·걷기 같은 반복 동작용)"

    bl_options = {'REGISTER', 'UNDO'}



    def execute(self, context):

        arm, act = current_action(context)

        if not require_copy(self, act):

            return {'CANCELLED'}

        f0, f1 = act.frame_range

        n = 0

        for fc in action_fcurves(act):

            v0 = fc.evaluate(f0)

            fc.keyframe_points.insert(f1, v0, options={'REPLACE'})

            n += 1

        context.scene.frame_set(context.scene.frame_current)

        self.report({'INFO'}, f"{int(f1)}프레임을 {int(f0)}프레임 자세로 맞춤 (커브 {n}개)")

        return {'FINISHED'}





class CRT_OT_retime(bpy.types.Operator):

    bl_idname = "crt_rig.retime"

    bl_label = "속도 적용"

    bl_description = "동작 전체 속도를 바꾼다. 1.25 = 25% 빠르게, 0.8 = 20% 느리게"

    bl_options = {'REGISTER', 'UNDO'}



    def execute(self, context):

        arm, act = current_action(context)

        if not require_copy(self, act):

            return {'CANCELLED'}

        k = context.scene.crt_extra.speed

        if k <= 0:

            return {'CANCELLED'}

        f0 = act.frame_range[0]

        for fc in action_fcurves(act):

            for kp in fc.keyframe_points:

                for attr in ("co", "handle_left", "handle_right"):

                    p = getattr(kp, attr)

                    p.x = f0 + (p.x - f0) / k

            fc.update()

        if act.use_frame_range:

            act.frame_end = f0 + (act.frame_end - f0) / k

        start, end = act.frame_range

        context.scene.frame_start, context.scene.frame_end = int(start), int(round(end))

        self.report({'INFO'}, f"속도 {k:.2f}배 · 길이 {int(round(end - start)) + 1}프레임")

        return {'FINISHED'}





class CRT_OT_trim(bpy.types.Operator):

    bl_idname = "crt_rig.trim"

    bl_label = "구간 적용"

    bl_description = "내보낼 구간을 시작·끝 프레임으로 정한다. 키는 지우지 않고 범위만 바꾼다"

    bl_options = {'REGISTER', 'UNDO'}



    def execute(self, context):

        arm, act = current_action(context)

        if not require_copy(self, act):

            return {'CANCELLED'}

        x = context.scene.crt_extra

        if x.trim_end <= x.trim_start:

            self.report({'WARNING'}, "끝 프레임이 시작보다 커야 합니다")

            return {'CANCELLED'}

        act.use_frame_range = True

        act.frame_start, act.frame_end = x.trim_start, x.trim_end

        context.scene.frame_start, context.scene.frame_end = x.trim_start, x.trim_end

        context.scene.frame_set(x.trim_start)

        return {'FINISHED'}





class CRT_OT_trim_from_scene(bpy.types.Operator):

    bl_idname = "crt_rig.trim_from_current"

    bl_label = "지금 범위 가져오기"

    bl_description = "지금 동작의 시작·끝 프레임을 구간 칸에 채운다"



    def execute(self, context):

        _, act = current_action(context)

        if act:

            x = context.scene.crt_extra

            x.trim_start, x.trim_end = int(act.frame_range[0]), int(act.frame_range[1])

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





class CRT_PT_stretch(_Sub, bpy.types.Panel):

    bl_label = "3+. 늘어나는 곳 찾기·정리"



    def draw(self, context):

        x = context.scene.crt_extra

        col = self.layout.column()

        row = col.row(align=True)

        row.prop(x, "scan_scope", expand=True)

        col.prop(x, "scan_samples")

        col.operator(CRT_OT_scan_stretch.bl_idname, icon='VIEWZOOM')

        col.prop(x, "heat_view")

        st = stretch_state(context)

        if st:

            box = col.box()

            line = f"심하게 늘어난 변 {st['bad']}개 · 최대 {st['max']}배"

            if st.get("before") is not None and st["before"] != st["bad"]:

                line = f"심하게 늘어난 변 {st['before']} → {st['bad']}개 · 최대 {st['max']}배"

            box.label(text=line, icon='ERROR' if st['bad'] else 'CHECKMARK')

            if st.get("note"):

                box.label(text=st["note"], icon='LOOP_BACK')

            box.label(text="가장 심한 장면 (누르면 그 프레임으로 이동)")

            for i, w in enumerate(st["worst"][:6]):

                op = box.operator(CRT_OT_goto_stretch.bl_idname, text=f"{w['take']} {w['frame']}f · {w['bone']} · {w['ratio']}배",

                                  icon='FRAME_NEXT')

                op.index = i

            box.prop(x, "region_cm")

        col.separator()

        col.label(text="정리", icon='BRUSH_DATA')

        col.operator(CRT_OT_select_stretched.bl_idname, icon='RESTRICT_SELECT_OFF')

        row = col.row(align=True)

        row.prop(x, "fix_mode", expand=True)

        row = col.row(align=True)

        if x.fix_mode == 'PRUNE':

            row.prop(x, "fix_reach")

        row.prop(x, "fix_smooth")

        col.prop(x, "fix_guard")

        col.operator(CRT_OT_fix_region.bl_idname, icon='MOD_SMOOTH')

        col.operator(CRT_OT_restore_region.bl_idname, icon='LOOP_BACK')





class CRT_PT_anim_tools(_Sub, bpy.types.Panel):

    bl_label = "4+. 동작 편집 도구"



    def draw(self, context):

        x = context.scene.crt_extra

        arm, act = current_action(context)

        col = self.layout.column()

        if not act:

            col.label(text="동작을 먼저 고르세요")

            return

        f0, f1 = act.frame_range

        col.label(text=f"{act.get(TAKE_KEY, act.name)} · {int(f0)}~{int(f1)}f · 지금 {context.scene.frame_current}f",

                  icon='ACTION')

        if not act.get("crt_copy"):

            col.label(text="원본 동작입니다. 4번의 [편집본 만들기]부터 누르세요", icon='INFO')

        row = col.row(align=True)

        row.operator(CRT_OT_key_jump.bl_idname, text="이전 키", icon='PREV_KEYFRAME').next = False

        row.operator(CRT_OT_key_jump.bl_idname, text="다음 키", icon='NEXT_KEYFRAME').next = True

        row = col.row(align=True)

        row.operator(CRT_OT_key_insert.bl_idname, icon='KEY_HLT')

        row.operator(CRT_OT_key_delete.bl_idname, icon='KEY_DEHLT')

        col.operator(CRT_OT_pose_mirror.bl_idname, icon='MOD_MIRROR')

        box = col.box()

        box.label(text="동작 세기 줄이기 (과한 동작 → 덜 늘어남)", icon='MOD_SMOOTH')

        box.prop(x, "soften_target", text="")

        row = box.row(align=True)

        row.prop(x, "soften_pct", slider=True)

        row.operator(CRT_OT_soften.bl_idname, text="적용")

        col.operator(CRT_OT_loop_close.bl_idname, icon='FILE_REFRESH')

        row = col.row(align=True)

        row.prop(x, "speed")

        row.operator(CRT_OT_retime.bl_idname, icon='TIME')

        row = col.row(align=True)

        row.prop(x, "trim_start")

        row.prop(x, "trim_end")

        row = col.row(align=True)

        row.operator(CRT_OT_trim_from_scene.bl_idname, icon='IMPORT')

        row.operator(CRT_OT_trim.bl_idname, icon='CENTER_ONLY')





class CRT_PT_decimate(_Sub, bpy.types.Panel):

    bl_label = "5-2. 면 수 줄이기"



    def draw(self, context):

        x = context.scene.crt_extra

        _, meshes = find_rig(context)

        col = self.layout.column()

        col.prop(x, "decimate_on")

        row = col.row(align=True)

        for r in (0.7, 0.5, 0.3, 0.2):

            row.operator(CRT_OT_decimate_preset.bl_idname, text=f"{int(r * 100)}%",

                         depress=x.decimate_on and abs(x.decimate_ratio - r) < 1e-3).ratio = r

        col.prop(x, "decimate_ratio", slider=True)

        col.prop(x, "decimate_symmetry")

        if meshes:

            base = sum(triangle_count(me, False) for me in meshes)

            if x.decimate_on:

                now = sum(triangle_count(me, True) for me in meshes)

                col.label(text=f"삼각형 {base:,} → {now:,} ({now * 100 // max(1, base)}%)", icon='MESH_DATA')

                col.label(text="내보낼 때 줄인 메시로 나갑니다. 원본 메시는 그대로", icon='INFO')

            else:

                col.label(text=f"삼각형 {base:,} (줄이기 꺼짐)", icon='MESH_DATA')





class CRT_ExtraSettings(bpy.types.PropertyGroup):

    scan_scope: EnumProperty(name="검사 범위", items=[('ALL', "모든 동작", ""), ('CURRENT', "지금 동작", "")], default='ALL')

    scan_samples: IntProperty(name="동작당 검사 프레임", default=12, min=3, max=60)

    heat_view: BoolProperty(name="늘어남 색 보기", default=False, update=heat_view_update)

    stretch_result: StringProperty(default="")

    region_cm: IntProperty(name="선택 반경(cm)", default=12, min=2, max=60)

    fix_reach: FloatProperty(name="허용 거리 배수", default=1.6, min=1.0, max=4.0,

                             description="가장 가까운 뼈 거리의 몇 배 안에 있는 뼈까지 남길지. 작을수록 깔끔하지만 경계가 딱딱해진다")

    fix_smooth: IntProperty(name="부드럽게", default=3, min=0, max=30, description="이웃 정점과 섞는 횟수")

    fix_mode: EnumProperty(name="정리 방식", items=[('SMOOTH', "부드럽게", "이웃 정점과 가중치를 섞기만 한다"),

                                                ('PRUNE', "먼 뼈 빼기", "가까운 뼈와 그 부모·자식만 남기고 부드럽게 한다")],

                           default='SMOOTH')

    fix_guard: BoolProperty(name="더 늘어나면 되돌리기", default=True,

                            description="정리 뒤 다시 검사해서 심하게 늘어난 변이 늘었으면 원래대로 되돌린다")

    decimate_on: BoolProperty(name="면 줄이기 켜기", default=False, update=decimate_on_update)

    decimate_ratio: FloatProperty(name="남길 비율", default=0.5, min=0.05, max=1.0, update=decimate_update)

    decimate_symmetry: BoolProperty(name="좌우 대칭 유지", default=True, update=decimate_update)

    speed: FloatProperty(name="속도 배율", default=1.0, min=0.1, max=5.0)

    soften_target: EnumProperty(name="줄일 뼈", items=[('SELECTED', "선택한 뼈", "")] +

                                [(k, v[0], "") for k, v in SOFTEN_GROUPS.items()], default='UPPER')

    soften_pct: IntProperty(name="세기(%)", default=70, min=10, max=100, subtype='PERCENTAGE')

    trim_start: IntProperty(name="시작", default=1)

    trim_end: IntProperty(name="끝", default=30)





classes = (CRT_ExtraSettings, CRT_OT_scan_stretch, CRT_OT_goto_stretch, CRT_OT_select_stretched, CRT_OT_fix_region,

           CRT_OT_restore_region, CRT_OT_decimate_preset, CRT_OT_key_jump, CRT_OT_key_insert, CRT_OT_key_delete,

           CRT_OT_pose_mirror, CRT_OT_soften, CRT_OT_loop_close, CRT_OT_retime, CRT_OT_trim, CRT_OT_trim_from_scene,

           )

panels = (CRT_PT_stretch, CRT_PT_anim_tools, CRT_PT_decimate)  # 등록 순서는 __init__.register()가 정한다





def register():

    for c in classes:

        bpy.utils.register_class(c)

    bpy.types.Scene.crt_extra = bpy.props.PointerProperty(type=CRT_ExtraSettings)





def unregister():

    del bpy.types.Scene.crt_extra

    for c in reversed(classes):

        bpy.utils.unregister_class(c)
