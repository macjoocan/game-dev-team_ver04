# Character Rig 캐릭터 리그 도구 (Blender 애드온)
# 캐릭터 FBX를 불러와 뼈 위치(기본 자세)·가중치·동작을 고치고, Unity가 같은 이름으로 읽는 FBX로 내보낸다.
# - 원본 FBX는 덮어쓰지 않는다. 내보내기는 항상 별도 파일(접미사)로 한다.
# - 뼈 이름·계층이 원본과 다르면 내보내지 않는다. Unity 프리팹은 이름·계층으로 뼈를 찾는다(ExistingCrewV6Builder).
# - 내보내기 설정은 원본을 그대로 왕복했을 때 뼈·정점 차이 0.001mm 이하로 확인한 값이다.
import json
import os

import blf
import bpy
import gpu
from bpy.props import BoolProperty, EnumProperty, IntProperty, StringProperty
from bpy_extras import view3d_utils
from gpu_extras.batch import batch_for_shader
from mathutils import Vector
from mathutils.kdtree import KDTree

bl_info = {
    "name": "Character Rig 캐릭터 리그 도구",
    "author": "Character Rig Art",
    "version": (0, 2, 0),
    "blender": (4, 2, 0),
    "location": "3D 뷰 > 사이드바(N) > Character Rig",
    "description": "FBX·GLB·Blend의 리그·가중치·동작 편집 및 GLB·FBX 내보내기",
    "category": "Rigging",
}

SNAPSHOT_KEY = "crt_rest"      # 불러올 때의 뼈 자세 {이름: [head, tail, roll]} (아마추어 로컬 좌표)
HIERARCHY_KEY = "crt_hier"     # 불러올 때의 뼈 이름·부모 [[이름, 부모], ...]
SOURCE_KEY = "crt_source"      # 원본 FBX 경로
TAKE_KEY = "crt_take"          # 동작의 짧은 이름(Unity take 이름 "Armature|<이 이름>")
EXPORT_KEY = "crt_export"      # 동작을 내보낼지
EDIT_SUFFIX = "_edit"
DEFAULT_EXPORT_DIR = os.path.join(os.path.expanduser("~"), "Documents", "CharacterRigExport")
MOVE_EPS = 0.01               # 이 거리(cm) 넘게 움직인 뼈만 "옮김"으로 센다

# 원본 캐릭터 FBX를 그대로 왕복해 확인한 내보내기 설정(Blender 5.2, 뼈·정점 최대 차이 3e-7m).
EXPORT_SETTINGS = dict(
    use_selection=True, object_types={'ARMATURE', 'MESH'}, apply_scale_options='FBX_SCALE_NONE', global_scale=1.0,
    axis_forward='-Z', axis_up='Y', add_leaf_bones=False, use_armature_deform_only=False,
    primary_bone_axis='Y', secondary_bone_axis='X', mesh_smooth_type='OFF', use_mesh_modifiers=False,
    bake_anim_use_nla_strips=False, bake_anim_force_startend_keying=True, bake_anim_simplify_factor=0.0,
)


# ---------------------------------------------------------------- 공용

def find_rig(context):
    """편집 중인 캐릭터 아마추어와 메시를 찾는다. 불러오기로 만든 아마추어(스냅샷 있음)만 대상이다."""
    obj = context.active_object
    if obj and obj.type == 'MESH' and obj.parent and obj.parent.type == 'ARMATURE':
        obj = obj.parent
    if not (obj and obj.type == 'ARMATURE' and SNAPSHOT_KEY in obj):
        obj = next((o for o in context.scene.objects if o.type == 'ARMATURE' and SNAPSHOT_KEY in o), None)
    if not obj:
        return None, []
    meshes = [o for o in context.scene.objects if o.type == 'MESH' and o.parent == obj]
    # 뼈 가중치로 움직이는 메시(몸·손)를 앞에, 뼈에 그냥 붙은 물체(술래잡기 손가락 마디 측정 메시 등)를 뒤에 둔다.
    # 손 도구는 meshes[0]을 대상으로 쓴다. 마디 메시가 앞에 오면 손가락을 못 찾는다(2026-10-30).
    meshes.sort(key=lambda m: (not is_skinned(m, obj), -len(m.data.vertices)))
    return obj, meshes


def is_skinned(me, arm):
    """뼈 가중치로 움직이는 메시인가(아마추어 모디파이어가 이 아마추어를 가리키고, 뼈에 직접 붙지 않음)."""
    return me.parent_type != 'BONE' and any(md.type == 'ARMATURE' and md.object == arm for md in me.modifiers)


def snapshot(arm):
    return json.loads(arm[SNAPSHOT_KEY])


def current_rest(arm):
    """지금 기본 자세. 편집 모드면 편집 중인 값을 읽는다."""
    if arm.mode == 'EDIT':
        return {b.name: (Vector(b.head), Vector(b.tail), b.roll) for b in arm.data.edit_bones}
    out = {}
    for b in arm.data.bones:
        out[b.name] = (b.head_local.copy(), b.tail_local.copy(), None)
    return out


def moved_bones(arm):
    """원본 대비 옮긴 뼈 [(이름, 머리 이동 cm, 꼬리 이동 cm)]. 아마추어 로컬 단위에 오브젝트 배율을 곱해 cm로 바꾼다."""
    snap = snapshot(arm)
    to_cm = arm.matrix_world.to_scale().x * 100.0
    out = []
    for name, (head, tail, _) in current_rest(arm).items():
        if name not in snap:
            continue
        dh = (head - Vector(snap[name][0])).length * to_cm
        dt = (tail - Vector(snap[name][1])).length * to_cm
        if dh > MOVE_EPS or dt > MOVE_EPS:
            out.append((name, dh, dt))
    return out


def rig_actions(arm):
    return [a for a in bpy.data.actions if a.get(TAKE_KEY) is not None and a.get("crt_rig") == arm.name]


def mirror_name(name):
    for a, b in (("Left", "Right"), ("Right", "Left")):
        if name.startswith(a):
            return b + name[len(a):]
    return None


def bad_vertices(me, bone_names, max_influence):
    """가중치 없음·뼈 수 초과 정점 번호."""
    groups = {g.index: g.name for g in me.vertex_groups}
    out = []
    for v in me.data.vertices:
        n = sum(1 for g in v.groups if g.weight > 0 and groups.get(g.group) in bone_names)
        if n == 0 or n > max_influence:
            out.append(v.index)
    return out


def edited_actions(arm):
    return [a for a in rig_actions(arm) if a.get("crt_copy")]


def view3d_override(context):
    if not context.window:
        return None  # 화면 없이(배치 모드) 돌 때
    for area in context.window.screen.areas:
        if area.type == 'VIEW_3D':
            region = next(r for r in area.regions if r.type == 'WINDOW')
            return context.temp_override(area=area, region=region)
    return None


def set_tool(context, tool_id):
    ov = view3d_override(context)
    if ov:
        with ov:
            bpy.ops.wm.tool_set_by_id(name=tool_id)


# ---------------------------------------------------------------- 원본 비교(철사 모양 복사본)

GHOST_KEY = "crt_ghost"


def find_ghost(arm):
    return next((o for o in bpy.data.objects if o.get(GHOST_KEY) == arm.name and o.type == 'ARMATURE'), None)


def make_ghost(context, arm, meshes):
    """불러온 직후의 캐릭터를 복사해 둔다. 뼈 위치·가중치를 고쳐도 이 복사본은 원본 그대로다."""
    g = arm.copy()
    g.data = arm.data.copy()
    for k in (SNAPSHOT_KEY, HIERARCHY_KEY, SOURCE_KEY):
        if k in g:
            del g[k]
    g[GHOST_KEY] = arm.name
    g.name = "원본비교_" + arm.name
    context.scene.collection.objects.link(g)
    if g.animation_data:
        for t in list(g.animation_data.nla_tracks):
            g.animation_data.nla_tracks.remove(t)
    for me in meshes:
        gm = me.copy()
        gm.data = me.data.copy()
        gm.name = "원본비교_" + me.name
        gm.parent = g
        gm[GHOST_KEY + "_mesh"] = arm.name
        for mod in gm.modifiers:
            if mod.type == 'ARMATURE':
                mod.object = g
        gm.display_type = 'WIRE'
        gm.hide_select = True
        context.scene.collection.objects.link(gm)
    g.hide_select = True
    return g


def apply_ghost(context):
    s = context.scene.crt_rig
    arm, _ = find_rig(context)
    if not arm:
        return
    g = find_ghost(arm)
    if not g:
        return
    show = s.ghost_mode != 'OFF'
    g.location = arm.location + Vector((s.ghost_offset if s.ghost_mode == 'SIDE' else 0.0, 0.0, 0.0))
    g.data.pose_position = arm.data.pose_position
    g.hide_set(True)  # 뼈는 숨기고 메시만 보인다
    for o in g.children:
        o.hide_set(not show)


def sync_ghost_action(context, act):
    arm, _ = find_rig(context)
    g = find_ghost(arm) if arm else None
    if not g:
        return
    src = bpy.data.actions.get(act.get("crt_src", "")) if act else None
    assign_action(g, src or act)
    apply_ghost(context)


def ghost_mode_update(self, context):
    apply_ghost(context)


# ---------------------------------------------------------------- 화면 표시

_handles = []
HINTS = {
    'EDIT_ARMATURE': ["뼈 위치 편집", "뼈 클릭 → 화살표를 끌어 옮기기 (G 키도 됨)", "회색 = 원래 자리 · 주황 = 옮긴 거리",
                      "메시는 그대로, 동작할 때 이 뼈를 중심으로 돈다"],
    'PAINT_WEIGHT': ["가중치 칠하기", "Ctrl+클릭으로 뼈 고르기 → 문질러 칠하기", "빨강 = 그 뼈를 100% 따라감 · 파랑 = 안 따라감",
                     "검정 = 어떤 뼈도 안 따라감(고쳐야 함)"],
    'POSE': ["동작 수정", "뼈 클릭 → 고리를 끌어 돌리기 (R 키도 됨)", "자동 키 켜짐: 돌리면 지금 프레임에 키가 들어감",
             "철사 모양 = 원본 동작"],
    'OBJECT': ["캐릭터 리그 도구", "오른쪽 N 패널의 Character Rig 탭에서 순서대로 진행"],
}


def _line_batch(points, color, width):
    sh = gpu.shader.from_builtin('POLYLINE_UNIFORM_COLOR')
    b = batch_for_shader(sh, 'LINES', {"pos": points})
    sh.bind()
    sh.uniform_float("viewportSize", gpu.state.viewport_get()[2:])
    sh.uniform_float("lineWidth", width)
    sh.uniform_float("color", color)
    b.draw(sh)


def _point_batch(points, color, size):
    sh = gpu.shader.from_builtin('POINT_UNIFORM_COLOR')
    b = batch_for_shader(sh, 'POINTS', {"pos": points})
    gpu.state.point_size_set(size)
    sh.bind()
    sh.uniform_float("color", color)
    b.draw(sh)


def _overlay_data(context):
    s = getattr(context.scene, "crt_rig", None)
    if not s or not s.show_overlay:
        return None
    arm, _ = find_rig(context)
    if not arm or arm.name not in context.view_layer.objects:
        return None
    return arm


def draw_view():
    context = bpy.context
    arm = _overlay_data(context)
    if not arm or not (arm.mode == 'EDIT' or arm.data.pose_position == 'REST'):
        return
    snap, mw = snapshot(arm), arm.matrix_world
    ghost, arrows, heads = [], [], []
    for name, h, t in moved_bones(arm):
        cur = current_rest(arm)[name]
        oh, ot = mw @ Vector(snap[name][0]), mw @ Vector(snap[name][1])
        ghost += [oh, ot]
        arrows += [oh, mw @ cur[0], ot, mw @ cur[1]]
        heads.append(oh)
    if not ghost:
        return
    gpu.state.depth_test_set('NONE')
    gpu.state.blend_set('ALPHA')
    _line_batch(ghost, (0.75, 0.75, 0.75, 0.9), 4.0)
    _line_batch(arrows, (1.0, 0.55, 0.1, 1.0), 2.0)
    _point_batch(heads, (0.75, 0.75, 0.75, 1.0), 8.0)
    gpu.state.blend_set('NONE')


def draw_pixel():
    context = bpy.context
    arm = _overlay_data(context)
    if not arm:
        return
    region, rv3d = context.region, context.region_data
    font = 0
    # 옮긴 뼈 옆에 cm 표시
    if arm.mode == 'EDIT' or arm.data.pose_position == 'REST':
        cur = current_rest(arm)
        blf.size(font, 13)
        blf.enable(font, blf.SHADOW)
        blf.shadow(font, 3, 0.0, 0.0, 0.0, 0.8)
        for name, h, t in moved_bones(arm):
            p = view3d_utils.location_3d_to_region_2d(region, rv3d, arm.matrix_world @ cur[name][0])
            if p:
                blf.color(font, 1.0, 0.6, 0.15, 1.0)
                blf.position(font, p.x + 10, p.y + 6, 0)
                blf.draw(font, f"{name}  {max(h, t):.1f}cm")
        blf.disable(font, blf.SHADOW)
    # 왼쪽 위 안내
    mode = context.mode if context.mode in HINTS else 'OBJECT'
    lines = list(HINTS[mode])
    moved, edited = len(moved_bones(arm)), len(edited_actions(arm))
    s = context.scene.crt_rig
    status = f"옮긴 뼈 {moved}개 · 편집한 동작 {edited}개"
    if s.check_result:
        res = json.loads(s.check_result)
        status += " · 점검 " + ("통과" if not res["errors"] else f"문제 {len(res['errors'])}개")
    st = getattr(context.scene, "crt_extra", None)
    if st and st.stretch_result:
        status += " · 심하게 늘어난 변 %d개" % json.loads(st.stretch_result)["bad"]
    lines.append(status)
    # 왼쪽 아래에 그린다. 왼쪽 위는 Blender 도구 막대·시점 이름과 겹친다.
    x, y = 70, 30 + (len(lines) - 1) * 20
    blf.enable(font, blf.SHADOW)
    blf.shadow(font, 3, 0.0, 0.0, 0.0, 0.8)
    blf.size(font, 18)
    blf.color(font, 1.0, 0.85, 0.3, 1.0)
    blf.position(font, x, y + 6, 0)
    blf.draw(font, lines[0])
    blf.size(font, 14)
    for i, line in enumerate(lines[1:]):
        last = i == len(lines) - 2
        blf.color(font, *((0.6, 1.0, 0.6, 1.0) if last else (0.95, 0.95, 0.95, 1.0)))
        blf.position(font, x, y - 20 - i * 20, 0)
        blf.draw(font, line)
    blf.disable(font, blf.SHADOW)


def check_rig(arm, meshes, max_influence):
    """내보내기 전 점검. (막는 문제, 알림) 목록을 돌려준다."""
    errors, notes = [], []
    hier = [[b.name, b.parent.name if b.parent else ""] for b in arm.data.bones]
    original = json.loads(arm[HIERARCHY_KEY])
    if hier != original:
        names, orig_names = {h[0] for h in hier}, {h[0] for h in original}
        if names - orig_names:
            errors.append("새 뼈: " + ", ".join(sorted(names - orig_names)))
        if orig_names - names:
            errors.append("없어진 뼈: " + ", ".join(sorted(orig_names - names)))
        if names == orig_names:
            errors.append("뼈 부모·순서가 원본과 다름")
    bone_names = {b.name for b in arm.data.bones}
    rigid = [me for me in meshes if not is_skinned(me, arm)]
    if rigid:   # 뼈에 붙어 통째로 따라가는 물체는 가중치가 없어도 된다
        notes.append(f"뼈에 붙은 물체 {len(rigid)}개(가중치 없이 뼈를 따라감): " + ", ".join(m.name for m in rigid[:4]) + (" 외" if len(rigid) > 4 else ""))
    for me in meshes:
        if me in rigid:
            continue
        groups = {g.index: g.name for g in me.vertex_groups}
        none, over, unnorm = 0, 0, 0
        for v in me.data.vertices:
            ws = [g.weight for g in v.groups if g.weight > 0 and groups.get(g.group) in bone_names]
            if not ws:
                none += 1
            if len(ws) > max_influence:
                over += 1
            if ws and abs(sum(ws) - 1.0) > 0.01:
                unnorm += 1
        if none:
            errors.append(f"{me.name}: 가중치 없는 정점 {none}개 (Unity에서 원점에 남음)")
        if over:
            notes.append(f"{me.name}: 뼈 {max_influence}개 넘게 받는 정점 {over}개 (Unity는 기본 4개만 씀) → [뼈 수 제한·정규화]")
        if unnorm:
            notes.append(f"{me.name}: 합이 1이 아닌 정점 {unnorm}개 → [뼈 수 제한·정규화]")
    moved = moved_bones(arm)
    notes.append(f"옮긴 뼈 {len(moved)}개")
    return errors, notes


# ---------------------------------------------------------------- 불러오기

class CRT_OT_import(bpy.types.Operator):
    bl_idname = "crt_rig.import_fbx"
    bl_label = "캐릭터 FBX 불러오기"
    bl_description = "새 장면을 만들어 캐릭터 FBX를 불러오고, 지금 뼈 자세를 원본으로 기록한다"

    def execute(self, context):
        s = context.scene.crt_rig
        path = bpy.path.abspath(s.source_path)
        if not os.path.isfile(path):
            self.report({'ERROR'}, f"파일이 없음: {path}")
            return {'CANCELLED'}
        if os.path.getsize(path) < 1024:
            self.report({'ERROR'}, "LFS 포인터 파일로 보임. git lfs pull 후 다시 시도")
            return {'CANCELLED'}
        if context.window:
            scene = bpy.data.scenes.new("CRT_" + os.path.splitext(os.path.basename(path))[0])
            scene.crt_rig.source_path = s.source_path
            scene.crt_rig.export_dir = s.export_dir
            scene.crt_rig.export_suffix = s.export_suffix
            context.window.scene = scene
        else:
            scene = context.scene  # 화면 없이 돌 때는 지금 장면에 불러온다
        before = set(bpy.data.actions)
        bpy.ops.import_scene.fbx(filepath=path, automatic_bone_orientation=False, ignore_leaf_bones=False)
        arm = next((o for o in scene.objects if o.type == 'ARMATURE'), None)
        if not arm:
            self.report({'ERROR'}, "아마추어가 없는 FBX")
            return {'CANCELLED'}
        arm[SNAPSHOT_KEY] = json.dumps({b.name: [list(b.head_local), list(b.tail_local), 0.0] for b in arm.data.bones})
        arm[HIERARCHY_KEY] = json.dumps([[b.name, b.parent.name if b.parent else ""] for b in arm.data.bones])
        arm[SOURCE_KEY] = path
        # roll은 편집 모드에서만 읽힌다.
        context.view_layer.objects.active = arm
        bpy.ops.object.mode_set(mode='EDIT')
        snap = json.loads(arm[SNAPSHOT_KEY])
        for b in arm.data.edit_bones:
            snap[b.name][2] = b.roll
        bpy.ops.object.mode_set(mode='OBJECT')
        arm[SNAPSHOT_KEY] = json.dumps(snap)
        # FBX 불러오기는 동작 이름 앞에 "Armature|"를 붙인다. take 이름이 늘어나지 않게 짧은 이름을 따로 둔다.
        for act in bpy.data.actions:
            if act in before:
                continue
            act[TAKE_KEY] = act.name.split("|")[-1]
            act[EXPORT_KEY] = True
            act["crt_rig"] = arm.name
            act.use_fake_user = True
        arm.show_in_front = True
        arm.data.display_type = 'OCTAHEDRAL'
        meshes = [o for o in scene.objects if o.type == 'MESH' and o.parent == arm]
        make_ghost(context, arm, meshes)
        for o in scene.objects:
            o.select_set(o == arm)
        context.view_layer.objects.active = arm
        scene.frame_start, scene.frame_end = 1, 1
        acts = rig_actions(arm)
        idle = next((a for a in acts if a[TAKE_KEY] == "Idle"), acts[0] if acts else None)
        if idle:
            scene.crt_rig.action = idle.name
            bpy.ops.crt_rig.play_action()
        apply_ghost(context)
        self.report({'INFO'}, f"뼈 {len(arm.data.bones)}개, 동작 {len(acts)}개를 불러옴")
        return {'FINISHED'}


# ---------------------------------------------------------------- 뼈 위치

class CRT_OT_edit_bones(bpy.types.Operator):
    bl_idname = "crt_rig.edit_bones"
    bl_label = "뼈 위치 편집 시작"
    bl_description = "기본 자세 편집 모드로 들어간다. 메시는 그대로 두고 뼈만 옮겨진다(좌우 대칭 켜짐)"

    def execute(self, context):
        arm, _ = find_rig(context)
        if not arm:
            self.report({'ERROR'}, "먼저 캐릭터 FBX를 불러오세요")
            return {'CANCELLED'}
        if context.mode != 'OBJECT':
            bpy.ops.object.mode_set(mode='OBJECT')
        for o in context.scene.objects:
            o.select_set(o == arm)
        context.view_layer.objects.active = arm
        arm.data.pose_position = 'REST'
        arm.data.use_mirror_x = context.scene.crt_rig.mirror
        bpy.ops.object.mode_set(mode='EDIT')
        set_tool(context, "builtin.move")
        apply_ghost(context)
        return {'FINISHED'}


class CRT_OT_select_children(bpy.types.Operator):
    bl_idname = "crt_rig.select_children"
    bl_label = "자식 뼈도 선택"
    bl_description = "선택한 뼈 아래의 뼈를 모두 같이 선택한다. 팔 전체·다리 전체를 한 번에 옮길 때 쓴다"

    @classmethod
    def poll(cls, context):
        return context.mode == 'EDIT_ARMATURE'

    def execute(self, context):
        for b in list(context.selected_editable_bones):
            for c in b.children_recursive:
                c.select = c.select_head = c.select_tail = True
        return {'FINISHED'}


class CRT_OT_reset_bones(bpy.types.Operator):
    bl_idname = "crt_rig.reset_bones"
    bl_label = "원래 위치로"
    bl_description = "뼈를 불러올 때 위치로 되돌린다"
    selected_only: BoolProperty(default=True)

    def execute(self, context):
        arm, _ = find_rig(context)
        if not arm:
            return {'CANCELLED'}
        was = arm.mode
        context.view_layer.objects.active = arm
        if was != 'EDIT':
            bpy.ops.object.mode_set(mode='EDIT')
        snap = snapshot(arm)
        n = 0
        # 대칭 편집이 켜져 있으면 반대쪽 뼈 값이 되돌린 값을 덮어쓴다(캐릭터 원본은 좌우가 1~2cm 다르다).
        # 되돌리는 동안 끄고, 선택 뼈만 되돌릴 때는 반대쪽 짝도 같이 되돌린다.
        mirror = arm.data.use_mirror_x
        arm.data.use_mirror_x = False
        targets = {b.name for b in arm.data.edit_bones if b.select or not self.selected_only}
        if self.selected_only and mirror:
            targets |= {mirror_name(n) for n in targets if mirror_name(n)}
        for b in arm.data.edit_bones:
            if b.name in snap and b.name in targets:
                b.head, b.tail, b.roll = Vector(snap[b.name][0]), Vector(snap[b.name][1]), snap[b.name][2]
                n += 1
        arm.data.use_mirror_x = mirror
        if was != 'EDIT':
            bpy.ops.object.mode_set(mode=was)
        self.report({'INFO'}, f"뼈 {n}개를 되돌림")
        return {'FINISHED'}


class CRT_OT_finish_edit(bpy.types.Operator):
    bl_idname = "crt_rig.finish_edit"
    bl_label = "동작으로 확인"
    bl_description = "편집을 끝내고 고른 동작을 재생한다. 원본(철사 모양)을 옆에 세워 같이 움직인다"

    def execute(self, context):
        arm, _ = find_rig(context)
        if context.mode != 'OBJECT':
            bpy.ops.object.mode_set(mode='OBJECT')
        if not arm:
            return {'CANCELLED'}
        arm.data.pose_position = 'POSE'
        s = context.scene.crt_rig
        if s.ghost_mode == 'OFF':
            s.ghost_mode = 'SIDE'
        if bpy.data.actions.get(s.action):
            bpy.ops.crt_rig.play_action()
        if context.screen and not context.screen.is_animation_playing:
            ov = view3d_override(context)
            if ov:
                with ov:
                    bpy.ops.screen.animation_play()
        return {'FINISHED'}


# ---------------------------------------------------------------- 가중치

class CRT_OT_weight_paint(bpy.types.Operator):
    bl_idname = "crt_rig.weight_paint"
    bl_label = "가중치 칠하기"
    bl_description = "메시를 가중치 칠하기 모드로 연다. Ctrl+클릭으로 뼈를 고르면 그 뼈의 가중치를 칠한다"

    def execute(self, context):
        arm, meshes = find_rig(context)
        if not meshes:
            self.report({'ERROR'}, "캐릭터 메시가 없음")
            return {'CANCELLED'}
        if context.mode != 'OBJECT':
            bpy.ops.object.mode_set(mode='OBJECT')
        me = meshes[0]
        for o in context.scene.objects:
            o.select_set(o in (arm, me))
        context.view_layer.objects.active = me
        arm.data.pose_position = 'POSE'
        bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
        context.tool_settings.use_auto_normalize = True
        context.tool_settings.vertex_group_user = 'ACTIVE'  # 가중치 없는 곳을 검정으로 보여 준다
        active_bone = arm.data.bones.active
        if active_bone and me.vertex_groups.get(active_bone.name):
            me.vertex_groups.active_index = me.vertex_groups[active_bone.name].index
        me.data.use_mirror_x = context.scene.crt_rig.mirror
        return {'FINISHED'}


class CRT_OT_limit_normalize(bpy.types.Operator):
    bl_idname = "crt_rig.limit_normalize"
    bl_label = "뼈 수 제한·정규화"
    bl_description = "정점마다 영향 뼈를 설정 개수로 줄이고, 아주 작은 값은 지우고, 합을 1로 맞춘다"

    def execute(self, context):
        arm, meshes = find_rig(context)
        limit = context.scene.crt_rig.max_influence
        prev_mode = context.mode
        if prev_mode != 'OBJECT':
            bpy.ops.object.mode_set(mode='OBJECT')
        # Blender 정점 그룹 연산자는 다른 연산자 안에서 대상 메시를 못 받아 아무 일도 안 할 때가 있다. 값을 직접 고친다.
        bone_names = {b.name for b in arm.data.bones}
        changed = 0
        for me in meshes:
            groups = me.vertex_groups
            for v in me.data.vertices:
                ws = sorted(((g.weight, g.group) for g in v.groups if groups[g.group].name in bone_names), reverse=True)
                keep = [(w, gi) for w, gi in ws if w >= 0.001][:limit] or ws[:1]  # 다 작으면 가장 큰 하나는 남긴다
                total = sum(w for w, _ in keep)
                if not keep or total <= 0:
                    continue
                new = {gi: w / total for w, gi in keep}
                old = {gi: w for w, gi in ws}
                if old.keys() == new.keys() and all(abs(old[k] - new[k]) < 1e-6 for k in new):
                    continue
                for gi in old:
                    if gi not in new:
                        groups[gi].remove([v.index])
                for gi, w in new.items():
                    groups[gi].add([v.index], w, 'REPLACE')
                changed += 1
        if prev_mode == 'PAINT_WEIGHT':
            bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
        self.report({'INFO'}, f"정점 {changed}개를 뼈 {limit}개 이하·합 1로 고침")
        return {'FINISHED'}


class CRT_OT_mirror_weights(bpy.types.Operator):
    bl_idname = "crt_rig.mirror_weights"
    bl_label = "가중치 좌우 복사"
    bl_description = "한쪽 가중치를 반대쪽 같은 자리 정점에 복사한다. Left/Right 뼈 이름은 서로 바꿔 넣는다"
    direction: EnumProperty(items=[('L2R', "왼쪽 → 오른쪽", ""), ('R2L', "오른쪽 → 왼쪽", "")], default='L2R')

    def execute(self, context):
        _, meshes = find_rig(context)
        if context.mode != 'OBJECT':
            bpy.ops.object.mode_set(mode='OBJECT')
        # 아마추어 로컬 X가 좌우다(LeftArm X>0). 메시는 아마추어 자식이라 같은 축을 쓴다.
        src_sign = 1.0 if self.direction == 'L2R' else -1.0
        tol = context.scene.crt_rig.mirror_tolerance_cm / 100.0
        report = []
        for me in meshes:
            verts = me.data.vertices
            mw = me.matrix_world
            to_m = mw.to_scale().x
            name_of = {g.index: g.name for g in me.vertex_groups}
            # 짝은 보내는 쪽(가운데 포함) 정점에서만 찾고, 값은 고치기 전에 떠 둔다.
            # 받는 쪽 정점까지 후보에 넣으면 가운데 근처에서 방금 비운 정점을 짝으로 골라 가중치가 사라진다.
            sources = [v for v in verts if v.co.x * src_sign >= -1e-6]
            saved = {v.index: [(name_of[g.group], g.weight) for g in v.groups if g.weight > 0] for v in sources}
            tree = KDTree(len(sources))
            for v in sources:
                tree.insert(v.co, v.index)
            tree.balance()
            copied, missed = 0, 0
            for v in verts:
                if v.co.x * src_sign >= -1e-6:
                    continue  # 받는 쪽 정점만
                target = Vector((-v.co.x, v.co.y, v.co.z))
                co, idx, dist = tree.find(target)
                if idx is None or dist * to_m > tol or not saved[idx]:
                    missed += 1
                    continue
                for g in list(v.groups):
                    me.vertex_groups[g.group].remove([v.index])
                for n, weight in saved[idx]:
                    dst = mirror_name(n) or n
                    vg = me.vertex_groups.get(dst) or me.vertex_groups.new(name=dst)
                    vg.add([v.index], weight, 'REPLACE')
                copied += 1
            report.append(f"{me.name}: {copied}개 복사, 짝 없음 {missed}개")
        self.report({'INFO'}, " / ".join(report))
        return {'FINISHED'}


# ---------------------------------------------------------------- 동작

def action_items(self, context):
    arm, _ = find_rig(context)
    if not arm:
        return [('NONE', "(동작 없음)", "")]
    items = [(a.name, a[TAKE_KEY] + ("  [편집본]" if a.get("crt_copy") else ""), "") for a in rig_actions(arm)]
    return items or [('NONE', "(동작 없음)", "")]


def assign_action(arm, act):
    if not arm.animation_data:
        arm.animation_data_create()
    arm.animation_data.action = act
    slots = getattr(act, "slots", None)
    if slots and hasattr(arm.animation_data, "action_slot") and arm.animation_data.action_slot is None and len(slots):
        arm.animation_data.action_slot = slots[0]


class CRT_OT_play_action(bpy.types.Operator):
    bl_idname = "crt_rig.play_action"
    bl_label = "이 동작 보기"
    bl_description = "고른 동작을 캐릭터에 걸고 장면 길이를 동작 길이에 맞춘다"

    def execute(self, context):
        arm, _ = find_rig(context)
        act = bpy.data.actions.get(context.scene.crt_rig.action)
        if not (arm and act):
            return {'CANCELLED'}
        if context.mode not in {'OBJECT', 'POSE'}:
            bpy.ops.object.mode_set(mode='OBJECT')
        arm.data.pose_position = 'POSE'
        assign_action(arm, act)
        start, end = act.frame_range
        context.scene.frame_start, context.scene.frame_end = int(start), int(end)
        context.scene.frame_set(int(start))
        sync_ghost_action(context, act)
        return {'FINISHED'}


class CRT_OT_copy_action(bpy.types.Operator):
    bl_idname = "crt_rig.copy_action"
    bl_label = "편집본 만들기"
    bl_description = "고른 동작을 복사해 새 take(<이름>_edit)로 만든다. 원본 동작은 그대로 둔다"

    def execute(self, context):
        arm, _ = find_rig(context)
        src = bpy.data.actions.get(context.scene.crt_rig.action)
        if not (arm and src):
            return {'CANCELLED'}
        take = src[TAKE_KEY] + EDIT_SUFFIX
        n = 2
        while any(a.get(TAKE_KEY) == take for a in rig_actions(arm)):
            take = f"{src[TAKE_KEY]}{EDIT_SUFFIX}{n}"
            n += 1
        dup = src.copy()
        dup.name = "Armature|" + take
        dup[TAKE_KEY], dup[EXPORT_KEY], dup["crt_copy"] = take, True, True
        dup["crt_src"] = src.get("crt_src", src.name)
        dup.use_fake_user = True
        context.scene.crt_rig.action = dup.name
        bpy.ops.crt_rig.play_action()
        if context.mode != 'POSE':
            context.view_layer.objects.active = arm
            bpy.ops.object.mode_set(mode='POSE')
        context.scene.tool_settings.use_keyframe_insert_auto = True
        set_tool(context, "builtin.rotate")
        if context.scene.crt_rig.ghost_mode == 'OFF':
            context.scene.crt_rig.ghost_mode = 'OVERLAY'
        self.report({'INFO'}, f"'{take}'를 만듦. 포즈 모드에서 뼈를 돌리고 I 키로 키를 넣으세요")
        return {'FINISHED'}


class CRT_OT_import_motions(bpy.types.Operator):
    bl_idname = "crt_rig.import_motions"
    bl_label = "동작 FBX 더 불러오기"
    bl_description = "같은 리그로 만든 다른 FBX(이모트·무기 동작)에서 동작만 가져와 고친 캐릭터에 걸어 본다"
    filepath: StringProperty(subtype='FILE_PATH')
    filter_glob: StringProperty(default="*.fbx", options={'HIDDEN'})

    def invoke(self, context, event):
        context.window_manager.fileselect_add(self)
        return {'RUNNING_MODAL'}

    def execute(self, context):
        arm, _ = find_rig(context)
        if not arm or not os.path.isfile(self.filepath):
            return {'CANCELLED'}
        if context.mode != 'OBJECT':
            bpy.ops.object.mode_set(mode='OBJECT')
        scene = context.scene
        before_objs, before_acts = set(scene.objects), set(bpy.data.actions)
        bpy.ops.import_scene.fbx(filepath=self.filepath, automatic_bone_orientation=False, ignore_leaf_bones=False)
        new_objs = [o for o in scene.objects if o not in before_objs]
        bone_names = {b.name for b in arm.data.bones}
        added = []
        # Meshy 동작 FBX는 take 이름이 "baselayer"뿐이라 파일 이름으로 take 이름을 짓는다.
        stem = os.path.splitext(os.path.basename(self.filepath))[0]
        file_take = stem.split("_Emote_")[-1] if "_Emote_" in stem else stem
        file_take = "Emote_" + file_take if "_Emote_" in stem else file_take
        new_acts = [a for a in bpy.data.actions if a not in before_acts]
        for act in new_acts:
            paths = {fc.data_path.split('"')[1] for fc in getattr(act, "fcurves", []) if fc.data_path.startswith("pose.bones")}
            if not paths:
                for layer in getattr(act, "layers", []):
                    for strip in layer.strips:
                        for bag in strip.channelbags:
                            paths |= {fc.data_path.split('"')[1] for fc in bag.fcurves if fc.data_path.startswith("pose.bones")}
            if paths and not paths <= bone_names:
                bpy.data.actions.remove(act)  # 뼈 이름이 다른 리그 동작은 버린다
                continue
            take = act.name.split("|")[-1]
            if take.lower() in {"baselayer", "take 001", "mixamo.com"}:
                take = file_take if len(new_acts) == 1 else f"{file_take}_{take}"
            act[TAKE_KEY] = take
            act[EXPORT_KEY] = False  # 다른 파일 동작은 기본으로 캐릭터 FBX에 넣지 않는다
            act["crt_rig"] = arm.name
            act["crt_from"] = os.path.basename(self.filepath)
            act.use_fake_user = True
            added.append(act)
        for o in new_objs:
            data = o.data
            bpy.data.objects.remove(o, do_unlink=True)
            if data is not None and data.users == 0:
                (bpy.data.meshes if isinstance(data, bpy.types.Mesh) else bpy.data.armatures).remove(data)
        for o in scene.objects:
            o.select_set(o == arm)
        context.view_layer.objects.active = arm
        if added:
            scene.crt_rig.action = added[0].name
            bpy.ops.crt_rig.play_action()
        self.report({'INFO'} if added else {'WARNING'}, f"동작 {len(added)}개를 가져옴" if added else "맞는 동작이 없음")
        return {'FINISHED'}


class CRT_OT_toggle_rest(bpy.types.Operator):
    bl_idname = "crt_rig.toggle_rest"
    bl_label = "기본 자세 ↔ 동작"
    bl_description = "기본 자세와 동작 재생 자세를 바꿔 본다"

    def execute(self, context):
        arm, _ = find_rig(context)
        if arm:
            arm.data.pose_position = 'REST' if arm.data.pose_position == 'POSE' else 'POSE'
            apply_ghost(context)
        return {'FINISHED'}


class CRT_UL_actions(bpy.types.UIList):
    def draw_item(self, context, layout, data, item, icon, active_data, active_propname, index):
        row = layout.row(align=True)
        row.prop(item, '["%s"]' % EXPORT_KEY, text="")
        row.label(text=item.get(TAKE_KEY, item.name) + ("  [편집본]" if item.get("crt_copy") else ""))

    def filter_items(self, context, data, propname):
        arm, _ = find_rig(context)
        items = getattr(data, propname)
        flags = [self.bitflag_filter_item if (arm and a.get("crt_rig") == arm.name and a.get(TAKE_KEY) is not None) else 0 for a in items]
        return flags, []


# ---------------------------------------------------------------- 점검·내보내기

class CRT_OT_check(bpy.types.Operator):
    bl_idname = "crt_rig.check"
    bl_label = "점검"
    bl_description = "뼈 이름·계층, 가중치 빠진 정점, 정점당 뼈 수를 확인한다"

    def execute(self, context):
        arm, meshes = find_rig(context)
        if not arm:
            return {'CANCELLED'}
        if context.mode != 'OBJECT':
            bpy.ops.object.mode_set(mode='OBJECT')
        errors, notes = check_rig(arm, meshes, context.scene.crt_rig.max_influence)
        context.scene.crt_rig.check_result = json.dumps({"errors": errors, "notes": notes}, ensure_ascii=False)
        self.report({'ERROR'} if errors else {'INFO'}, "막는 문제 %d개, 알림 %d개" % (len(errors), len(notes)))
        return {'FINISHED'}


class CRT_OT_export(bpy.types.Operator):
    bl_idname = "crt_rig.export_fbx"
    bl_label = "Unity용 FBX 내보내기"
    bl_description = "점검을 통과하면 원본과 다른 이름으로 FBX를 내보내고, 바꾼 내용을 같은 이름의 .json에 남긴다"

    def execute(self, context):
        s = context.scene.crt_rig
        arm, meshes = find_rig(context)
        if not arm:
            self.report({'ERROR'}, "먼저 캐릭터 FBX를 불러오세요")
            return {'CANCELLED'}
        if context.mode != 'OBJECT':
            bpy.ops.object.mode_set(mode='OBJECT')
        errors, notes = check_rig(arm, meshes, s.max_influence)
        s.check_result = json.dumps({"errors": errors, "notes": notes}, ensure_ascii=False)
        if errors:
            self.report({'ERROR'}, "점검에서 막힘: " + errors[0])
            return {'CANCELLED'}
        source = arm[SOURCE_KEY]
        # 기본 폴더는 Unity Assets 밖이다. Assets 안에 내보내면 Unity가 바로 가져와 .meta까지 생긴다.
        out_dir = bpy.path.abspath(s.export_dir) if s.export_dir else DEFAULT_EXPORT_DIR
        base = os.path.splitext(os.path.basename(source))[0]
        suffix = s.export_suffix.strip() or EDIT_SUFFIX
        out = os.path.join(out_dir, base + suffix + ".fbx")
        if os.path.normcase(os.path.abspath(out)) == os.path.normcase(os.path.abspath(source)):
            self.report({'ERROR'}, "원본 FBX는 덮어쓰지 않습니다. 접미사를 넣으세요")
            return {'CANCELLED'}
        os.makedirs(out_dir, exist_ok=True)

        acts = [a for a in rig_actions(arm) if a.get(EXPORT_KEY, True)] if s.include_actions else []
        # "모든 동작" 내보내기는 파일 안의 맞는 동작을 전부 넣는다(체크 해제한 것, 다른 장면 것까지).
        # 그래서 고른 동작마다 임시 NLA 트랙을 만들어 strip 단위로 내보낸다. take 이름 = strip 이름 = "Armature|<짧은 이름>".
        if not arm.animation_data:
            arm.animation_data_create()
        ad = arm.animation_data
        prev_action = ad.action
        prev_slot = getattr(ad, "action_slot", None)
        pose_pos = arm.data.pose_position
        muted = [t for t in ad.nla_tracks if not t.mute]
        temp_tracks = []
        try:
            arm.data.pose_position = 'POSE'
            ad.action = None
            for t in muted:
                t.mute = True
            for a in acts:
                track = ad.nla_tracks.new()
                track.name = "CRT_EXPORT"
                strip = track.strips.new("Armature|" + a[TAKE_KEY], int(a.frame_range[0]), a)
                strip.name = "Armature|" + a[TAKE_KEY]
                slots = getattr(a, "slots", None)
                if slots and hasattr(strip, "action_slot") and strip.action_slot is None and len(slots):
                    strip.action_slot = slots[0]
                temp_tracks.append(track)
            for o in context.scene.objects:
                o.select_set(o == arm or o in meshes)
            context.view_layer.objects.active = arm
            # 면 줄이기가 켜져 있으면 수정자를 적용해 내보낸다(FBX 내보내기는 Armature 수정자는 빼고 적용한다).
            from . import extras
            use_mods = any(m.show_viewport for m in extras.decimate_mods(meshes))
            bpy.ops.export_scene.fbx(filepath=out, bake_anim=bool(acts), bake_anim_use_all_actions=False,
                                     **dict(EXPORT_SETTINGS, bake_anim_use_nla_strips=bool(acts), use_mesh_modifiers=use_mods))
        finally:
            for t in temp_tracks:
                ad.nla_tracks.remove(t)
            for t in muted:
                t.mute = False
            ad.action = prev_action
            if prev_action and prev_slot is not None and hasattr(ad, "action_slot"):
                ad.action_slot = prev_slot
            arm.data.pose_position = pose_pos

        moved = moved_bones(arm)
        report = {
            "source": source, "output": out,
            "moved_bones_cm": {n: {"head": round(h, 3), "tail": round(t, 3)} for n, h, t in moved},
            "takes": ["Armature|" + a[TAKE_KEY] for a in acts],
            "edited_takes": ["Armature|" + a[TAKE_KEY] for a in acts if a.get("crt_copy")],
            "notes": notes,
            "triangles": sum(extras.triangle_count(me, use_mods) for me in meshes),
            "decimate_ratio": context.scene.crt_extra.decimate_ratio if use_mods else 1.0,
        }
        with open(os.path.splitext(out)[0] + ".json", "w", encoding="utf-8") as f:
            json.dump(report, f, ensure_ascii=False, indent=2)
        s.last_export = out
        self.report({'INFO'}, f"내보냄: {out} (옮긴 뼈 {len(moved)}개, take {len(acts)}개)")
        return {'FINISHED'}


class CRT_OT_show_problems(bpy.types.Operator):
    bl_idname = "crt_rig.show_problems"
    bl_label = "문제 정점 보기"
    bl_description = "가중치가 없거나 뼈를 너무 많이 받는 정점을 선택해 화면에 보여 준다"

    def execute(self, context):
        arm, meshes = find_rig(context)
        if not meshes:
            return {'CANCELLED'}
        if context.mode != 'OBJECT':
            bpy.ops.object.mode_set(mode='OBJECT')
        names = {b.name for b in arm.data.bones}
        me = meshes[0]
        bad = set(bad_vertices(me, names, context.scene.crt_rig.max_influence))
        for v in me.data.vertices:
            v.select = v.index in bad
        for o in context.scene.objects:
            o.select_set(o == me)
        context.view_layer.objects.active = me
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_mode(type='VERT')
        if bad:
            ov = view3d_override(context)
            if ov:
                with ov:
                    bpy.ops.view3d.view_selected()
        self.report({'WARNING'} if bad else {'INFO'}, f"문제 정점 {len(bad)}개를 선택함" if bad else "문제 정점 없음")
        return {'FINISHED'}


GUIDE_PATH = os.path.join(os.path.dirname(__file__), "GUIDE.md")
GUIDE_TEXT = "Character Rig 캐릭터 리그 가이드"


class CRT_OT_open_guide(bpy.types.Operator):
    bl_idname = "crt_rig.open_guide"
    bl_label = "가이드 문서 열기"
    bl_description = "작업 방법 문서를 새 창의 텍스트 편집기로 연다"

    def execute(self, context):
        text = bpy.data.texts.get(GUIDE_TEXT) or bpy.data.texts.new(GUIDE_TEXT)
        with open(GUIDE_PATH, encoding="utf-8") as f:
            text.from_string(f.read())
        text.cursor_set(0)
        before = set(context.window_manager.windows)
        bpy.ops.wm.window_new()
        win = next((w for w in context.window_manager.windows if w not in before), None)
        if win:
            area = max(win.screen.areas, key=lambda a: a.width * a.height)
            area.type = 'TEXT_EDITOR'
            sp = area.spaces.active
            sp.text = text
            sp.show_word_wrap = True
            sp.show_line_numbers = False
            sp.show_syntax_highlight = False
            sp.font_size = 14
        return {'FINISHED'}


# ---------------------------------------------------------------- 패널

class CRT_PT_main(bpy.types.Panel):
    bl_label = "캐릭터 리그 도구"
    bl_space_type = 'VIEW_3D'
    bl_region_type = 'UI'
    bl_category = "Character Rig"

    def draw(self, context):
        s = context.scene.crt_rig
        arm, meshes = find_rig(context)
        col = self.layout.column()
        col.operator(CRT_OT_open_guide.bl_idname, icon='HELP')

        box = col.box()
        box.label(text="1. 불러오기", icon='IMPORT')
        box.prop(s, "source_path", text="")
        box.operator(CRT_OT_import.bl_idname, icon='ARMATURE_DATA')
        if not arm:
            box.label(text="캐릭터 FBX를 고르고 불러오세요")
            return
        box.label(text=f"{arm.name}: 뼈 {len(arm.data.bones)}개 · 메시 {len(meshes)}개")
        col.label(text="아래 메뉴는 제목을 눌러 펴고 접습니다", icon='DOWNARROW_HLT')


class _RigSub:
    """메인 패널 아래 접히는 메뉴. 처음에는 접혀 있고, 연 상태는 Blender가 기억한다."""
    bl_space_type = 'VIEW_3D'
    bl_region_type = 'UI'
    bl_category = "Character Rig"
    bl_parent_id = "CRT_PT_main"
    bl_options = {'DEFAULT_CLOSED'}

    @classmethod
    def poll(cls, context):
        return find_rig(context)[0] is not None


class CRT_PT_view(_RigSub, bpy.types.Panel):
    bl_label = "보기 (원본 비교)"

    def draw(self, context):
        s = context.scene.crt_rig
        box = self.layout.column()
        box.prop(s, "show_overlay")
        row = box.row(align=True)
        row.prop(s, "ghost_mode", expand=True)
        if s.ghost_mode == 'SIDE':
            box.prop(s, "ghost_offset")


class CRT_PT_bones(_RigSub, bpy.types.Panel):
    bl_label = "2. 뼈 위치(기본 자세)"

    def draw(self, context):
        s = context.scene.crt_rig
        arm, _ = find_rig(context)
        box = self.layout.column()
        box.prop(s, "mirror")
        row = box.row(align=True)
        row.operator(CRT_OT_edit_bones.bl_idname, icon='EDITMODE_HLT')
        row.operator(CRT_OT_finish_edit.bl_idname, icon='PLAY')
        row = box.row(align=True)
        row.operator(CRT_OT_select_children.bl_idname, icon='CON_CHILDOF')
        row = box.row(align=True)
        row.operator(CRT_OT_reset_bones.bl_idname, text="선택 뼈 원래대로").selected_only = True
        row.operator(CRT_OT_reset_bones.bl_idname, text="전체 원래대로").selected_only = False
        moved = moved_bones(arm)
        if moved:
            sub = box.column(align=True)
            sub.label(text=f"옮긴 뼈 {len(moved)}개 (머리/꼬리 cm)")
            for name, h, t in moved[:12]:
                sub.label(text=f"  {name}: {h:.2f} / {t:.2f}")
            if len(moved) > 12:
                sub.label(text=f"  … 외 {len(moved) - 12}개")


class CRT_PT_weights(_RigSub, bpy.types.Panel):
    bl_label = "3. 가중치"

    def draw(self, context):
        s = context.scene.crt_rig
        box = self.layout.column()
        box.operator(CRT_OT_weight_paint.bl_idname, icon='BRUSH_DATA')
        row = box.row(align=True)
        row.operator(CRT_OT_mirror_weights.bl_idname, text="왼 → 오 복사").direction = 'L2R'
        row.operator(CRT_OT_mirror_weights.bl_idname, text="오 → 왼 복사").direction = 'R2L'
        box.prop(s, "mirror_tolerance_cm")
        row = box.row(align=True)
        row.prop(s, "max_influence")
        row.operator(CRT_OT_limit_normalize.bl_idname, text="제한·정규화")
        box.operator(CRT_OT_show_problems.bl_idname, icon='ERROR')


class CRT_PT_actions(_RigSub, bpy.types.Panel):
    bl_label = "4. 동작 확인·수정"

    def draw(self, context):
        s = context.scene.crt_rig
        box = self.layout.column()
        box.prop(s, "action", text="")
        row = box.row(align=True)
        row.operator(CRT_OT_play_action.bl_idname, icon='PLAY')
        row.operator("screen.animation_play", text="재생/멈춤", icon='PAUSE')
        row = box.row(align=True)
        row.operator(CRT_OT_toggle_rest.bl_idname, icon='ARMATURE_DATA')
        row.operator(CRT_OT_copy_action.bl_idname, icon='DUPLICATE')
        box.operator(CRT_OT_import_motions.bl_idname, icon='FILE_FOLDER')
        box.label(text="내보낼 take")
        box.template_list("CRT_UL_actions", "", bpy.data, "actions", s, "action_index", rows=4)


class CRT_PT_export(_RigSub, bpy.types.Panel):
    bl_label = "6. 점검·내보내기"

    def draw(self, context):
        s = context.scene.crt_rig
        box = self.layout.column()
        box.prop(s, "export_dir", text="폴더")
        row = box.row(align=True)
        row.prop(s, "export_suffix", text="접미사")
        row.prop(s, "include_actions", text="동작 포함")
        row = box.row(align=True)
        row.operator(CRT_OT_check.bl_idname, icon='VIEWZOOM')
        row.operator(CRT_OT_export.bl_idname, icon='EXPORT')
        if s.check_result:
            res = json.loads(s.check_result)
            sub = box.column(align=True)
            for e in res["errors"]:
                sub.label(text=e, icon='ERROR')
            for n in res["notes"]:
                sub.label(text=n, icon='INFO')
        if s.last_export:
            box.label(text="마지막: " + os.path.basename(s.last_export), icon='FILE_3D')


GUIDE_STEPS = (
    ("1. 불러오기", ["캐릭터 FBX를 고르고 [캐릭터 FBX 불러오기]", "새 장면이 생기고 원본은 그대로 남는다"]),
    ("2. 뼈 위치", ["[뼈 위치 편집 시작] → 뼈 클릭 → 화살표 끌기", "회색 = 원래 자리, 주황 = 옮긴 거리",
                  "팔 전체를 옮기려면 [자식 뼈도 선택]", "[동작으로 확인]으로 원본과 나란히 비교"]),
    ("3. 가중치", ["[가중치 칠하기] → Ctrl+클릭으로 뼈 고르기", "빨강 = 100% 따라감, 검정 = 안 따라감",
                 "끝나면 [제한·정규화] → [문제 정점 보기]"]),
    ("4. 동작", ["동작 고르기 → [편집본 만들기]", "뼈를 돌리면 자동으로 키가 들어감", "철사 모양 = 원본 동작"]),
    ("3+. 늘어나는 곳", ["[늘어나는 곳 찾기] → 빨강이 심한 곳", "목록을 누르면 그 장면으로 이동·주변 선택",
                      "[선택 부위 가중치 정리] → 전후 수치 확인"]),
    ("4+. 동작 편집", ["편집본에서 키 넣기·지우기·좌우 반전", "[반복 끝 맞추기]로 반복 동작 이음새 정리",
                    "속도 배율·구간으로 길이 조정"]),
    ("4++. 손가락", ["손가락 있는 캐릭터를 고르고 [손 검사 자세 재기]", "[Delta Mush로 손 가중치 굽기] → 다시 손 검사",
                   "[동작 손 검사]로 집게 손(엄지·검지 2.5cm) 찾기", "손 자세 버튼으로 보고 [손 포즈 키 넣기]"]),
    ("5. 메시 정리", ["[열린 모서리 세기] → [정점 합치기 → 노멀 다시]", "면 줄이기보다 먼저 한다(깨짐·실선 방지)"]),
    ("5-2. 면 수", ["[면 줄이기 켜기] → 비율 고르기(기본 50%)", "원본 메시는 그대로, 내보낼 때만 적용"]),
    ("5+. 후보 비교", ["설정을 바꿔 가며 같은 동작으로 [후보로 저장]", "표에서 비교 → [표 저장] → [교훈 기록]",
                    "기준은 임시 표시. 외형 승인은 따로"]),
    ("6. 내보내기", ["[점검] → [Unity용 FBX 내보내기]", "원본 이름 뒤에 접미사가 붙은 새 파일이 생김"]),
    ("6+. Unity 미리보기", ["Unity 메뉴 Character Rig > Crew v6 > Blender 수정본 미리보기", "[최신] → [불러오기] → 원본과 나란히 재생",
                         "Play 중 [내 캐릭터에 입히기]로 게임 안에서 확인"]),
)


class CRT_PT_guide(bpy.types.Panel):
    bl_label = "작업 가이드 (요약)"
    bl_space_type = 'VIEW_3D'
    bl_region_type = 'UI'
    bl_category = "Character Rig"
    bl_parent_id = "CRT_PT_main"
    bl_options = {'DEFAULT_CLOSED'}

    def draw(self, context):
        col = self.layout.column(align=True)
        for title, lines in GUIDE_STEPS:
            col.label(text=title, icon='RIGHTARROW_THIN')
            for line in lines:
                col.label(text="    " + line)
        col.separator()
        col.operator(CRT_OT_open_guide.bl_idname, icon='HELP')


class CRT_RigSettings(bpy.types.PropertyGroup):
    show_overlay: BoolProperty(name="바뀐 곳 화면에 표시", default=True,
                               description="옮긴 뼈의 원래 자리·이동 거리와 단계 안내를 3D 화면에 그린다")
    ghost_mode: EnumProperty(name="원본 비교", items=[('OFF', "끔", "원본을 숨긴다"),
                                                   ('OVERLAY', "겹치기", "원본을 철사 모양으로 같은 자리에 겹친다"),
                                                   ('SIDE', "옆에 세우기", "원본을 옆에 세워 같은 동작을 재생한다")],
                             default='OFF', update=ghost_mode_update)
    ghost_offset: bpy.props.FloatProperty(name="옆 간격(m)", default=1.8, min=0.5, max=5.0, update=ghost_mode_update)
    source_path: StringProperty(name="캐릭터 FBX", subtype='FILE_PATH',
                                default="")
    export_dir: StringProperty(name="내보낼 폴더", subtype='DIR_PATH', default="",
                               description="비우면 내 문서/CharacterRigExport에 저장한다")
    export_suffix: StringProperty(name="접미사", default=EDIT_SUFFIX,
                                  description="원본 이름 뒤에 붙는다. 원본을 덮어쓰지 않는다")
    include_actions: BoolProperty(name="동작 포함", default=True)
    mirror: BoolProperty(name="좌우 대칭 편집", default=True)
    mirror_tolerance_cm: IntProperty(name="좌우 짝 찾기 허용(cm)", default=1, min=0, max=10)
    max_influence: IntProperty(name="정점당 뼈", default=4, min=1, max=8)
    action: EnumProperty(name="동작", items=action_items)
    action_index: IntProperty(default=0)
    check_result: StringProperty(default="")
    last_export: StringProperty(default="")


classes = (CRT_RigSettings, CRT_UL_actions, CRT_OT_import, CRT_OT_edit_bones, CRT_OT_select_children, CRT_OT_reset_bones,
           CRT_OT_finish_edit, CRT_OT_weight_paint, CRT_OT_limit_normalize, CRT_OT_mirror_weights, CRT_OT_play_action,
           CRT_OT_copy_action, CRT_OT_import_motions, CRT_OT_toggle_rest, CRT_OT_check, CRT_OT_export, CRT_OT_show_problems, CRT_OT_open_guide,
           CRT_PT_main)


def sub_panels():
    """접히는 메뉴. 하위 패널은 등록 순서대로 보이므로 작업 순서대로 한곳에서 정한다."""
    from . import extras, hand, probe
    return (CRT_PT_view, CRT_PT_bones, CRT_PT_weights, extras.CRT_PT_stretch, CRT_PT_actions, extras.CRT_PT_anim_tools,
            hand.CRT_PT_hand, probe.CRT_PT_clean, extras.CRT_PT_decimate, probe.CRT_PT_probe, CRT_PT_export, CRT_PT_guide)


def register():
    from . import general
    general.prepare()
    from . import extras, hand, probe
    for c in classes:
        bpy.utils.register_class(c)
    bpy.types.Scene.crt_rig = bpy.props.PointerProperty(type=CRT_RigSettings)
    extras.register()
    probe.register()
    hand.register()
    for c in sub_panels():
        bpy.utils.register_class(c)
    _handles.append(bpy.types.SpaceView3D.draw_handler_add(draw_view, (), 'WINDOW', 'POST_VIEW'))
    _handles.append(bpy.types.SpaceView3D.draw_handler_add(draw_pixel, (), 'WINDOW', 'POST_PIXEL'))
    general.register()


def unregister():
    from . import general
    general.unregister()
    for h in _handles:
        bpy.types.SpaceView3D.draw_handler_remove(h, 'WINDOW')
    _handles.clear()
    from . import extras, hand, probe
    for c in reversed(sub_panels()):
        bpy.utils.unregister_class(c)
    hand.unregister()
    probe.unregister()
    extras.unregister()
    del bpy.types.Scene.crt_rig
    for c in reversed(classes):
        bpy.utils.unregister_class(c)
