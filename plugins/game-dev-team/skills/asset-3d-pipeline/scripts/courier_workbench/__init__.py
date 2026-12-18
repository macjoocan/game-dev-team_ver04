"""AFTERLIGHT Courier workbench. No edits to the open scene."""
bl_info = {"name":"AFTERLIGHT Character Workbench", "version":(2,1,1),
           "blender":(5,3,0),"category":"Object","location":"View3D > Sidebar > AFTERLIGHT"}

import json
import os
from pathlib import Path
import subprocess
from datetime import datetime
import bpy
from bpy.props import StringProperty, EnumProperty, IntProperty, FloatProperty, BoolProperty

_job = None
_last = None
_message = '원본 GLB·FBX와 출력 폴더를 선택하세요'


class CourierSettings(bpy.types.PropertyGroup):
    source: StringProperty(name='원본 GLB · FBX', subtype='FILE_PATH')
    profile: EnumProperty(name='처리 방식',items=[
        ('humanoid','사람형 · 원본 유지','기존 의상과 동작을 유지합니다'),
        ('auto','자동 판별','등록한 전령 원본에만 배달복을 추가합니다'),
        ('courier','은발 전령 · 의상 생성','등록된 전령 v2 전용')])
    mapping: StringProperty(name='연결 JSON',subtype='FILE_PATH')
    offset: IntProperty(name='팔 여유 (mm)',min=0,max=150,default=0)
    paired: BoolProperty(name='두 손 함께 앞으로 · 위로 70%',default=False)
    waist_only: BoolProperty(name='허리끈만 밀착 · 가중치 유지',default=False)
    baku: StringProperty(name='Baku · ba.exe',subtype='FILE_PATH')
    baseline: StringProperty(name='비교 기준 폴더',subtype='DIR_PATH')
    clip: StringProperty(name='검수 동작')
    frames: StringProperty(name='프레임 (쉼표 구분)')
    shot: IntProperty(name='렌더 프레임 (-1 자동)',default=-1,min=-1)
    output: StringProperty(name='출력 폴더', subtype='DIR_PATH')
    godot: StringProperty(name='Godot 실행 파일', subtype='FILE_PATH')
    addons: StringProperty(name='확장 모듈 폴더', subtype='DIR_PATH')
    crew: StringProperty(name='Character Rig 상위 폴더', subtype='DIR_PATH')
    detail: EnumProperty(name='의상',items=[('night','상세형',''),('travel','경량형','')])
    mode: EnumProperty(name='밀착 · 가중치',items=[
        ('full','기본 보정',''),('light','약한 보정',''),('original','원본 비교','')])
    width: FloatProperty(name='몸통 폭 배율',min=.94,max=1.06,default=1.,precision=3)
    travel: IntProperty(name='달리기 팔 보정 (mm)',min=0,max=100,default=55)


def command(cfg,dest):
    if not cfg.source or not cfg.output:
        raise ValueError('원본과 출력 폴더를 모두 지정하세요')
    source=Path(bpy.path.abspath(cfg.source))
    if not source.is_file() or source.suffix.lower() not in ('.glb','.fbx'):
        raise ValueError('사람형 GLB 또는 FBX를 선택하세요')
    cmd=[bpy.app.binary_path,'-b','--factory-startup','--disable-autoexec','--python-exit-code','1',
         '-P',str(Path(__file__).with_name('worker.py')),'--','--source',str(source),
         '--dest',str(dest),'--mode',cfg.mode,'--detail',cfg.detail,'--width',str(round(cfg.width,4)),
         '--travel',str(cfg.travel)]
    cmd.extend(['--profile',cfg.profile,'--arm-mm',str(cfg.offset)])
    keys=['godot']
    if cfg.baku:
        keys+=['baku','baseline']
        if cfg.frames:
            cmd.extend(['--review-frames',cfg.frames])
        if cfg.shot>=0:
            cmd.extend(['--review-shot',str(cfg.shot)])
    if cfg.clip:
        cmd.extend(['--review-clip',cfg.clip])
    if cfg.paired:
        cmd.append('--paired')
    if cfg.waist_only:
        cmd.append('--waist-only')
    if cfg.profile!='humanoid':
        keys+=['addons','crew']
    if cfg.profile!='courier':
        keys.append('mapping')
    for key in keys:
        value=getattr(cfg,key)
        if value:
            path=Path(bpy.path.abspath(value))
            if not (path.is_file() if key in ('godot','mapping','baku') else path.is_dir()):
                raise ValueError('경로 확인 필요 '+key)
            cmd.extend(['--'+key,str(path)])
    return cmd


def redraw():
    for window in bpy.context.window_manager.windows:
        for area in window.screen.areas:
            if area.type=='VIEW_3D':
                area.tag_redraw()


def poll_job():
    global _job,_message
    if _job is None:
        return None
    if _job.poll() is None:
        return .7
    rc=_job.returncode
    _job=None
    try:
        if rc:
            raise RuntimeError(str(rc))
        data=json.loads((_last/'manifest.json').read_text(encoding='utf8'))
        contacts=sum(data['contactFrames'].values())
        gd={'PASS':'재생 확인','STATIC':'정적 반입','REVIEW':'동작 검토'}.get(data['godot'],'미실행')
        status='손 교차 미측정' if data.get('contactStatus')=='unmeasured' else f'손 교차 {contacts}곳'
        _message=f'{status} · Godot {gd}'
        if 'baku' in data:
            _message+=' · Baku '+data['baku']['status']
    except (OSError,ValueError,KeyError,RuntimeError):
        _message='실행 실패 · 출력 폴더의 로그 확인'
    redraw()
    return None


class COURIER_OT_build(bpy.types.Operator):
    bl_idname='courier.build'
    bl_label='보정 · 검사 · GLB 출력'
    @classmethod
    def poll(cls,context):
        return _job is None

    def execute(self,context):
        global _job,_last,_message
        cfg=context.window_manager.courier
        prefix=cfg.detail if cfg.profile=='courier' else cfg.profile
        dest=Path(bpy.path.abspath(cfg.output))/(prefix+datetime.now().strftime('-%Y%m%d-%H%M%S-%f'))
        try:
            cmd=command(cfg,dest)
            dest.parent.mkdir(parents=True,exist_ok=True)
            with dest.with_suffix('.log').open('xb') as log:
                _job=subprocess.Popen(cmd,stdout=log,stderr=subprocess.STDOUT,
                    creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        except (ValueError,OSError) as e:
            self.report({'ERROR'},str(e))
            return {'CANCELLED'}
        _last=dest
        _message='새 복사본을 만드는 중'
        bpy.app.timers.register(poll_job,first_interval=.7,persistent=True)
        return {'FINISHED'}


class COURIER_OT_open(bpy.types.Operator):
    bl_idname='courier.open_output'
    bl_label='결과 폴더 열기'
    def execute(self,context):
        if _last:
            bpy.ops.wm.path_open(filepath=str(_last if _last.is_dir() else _last.parent))
        return {'FINISHED'}


class COURIER_PT_panel(bpy.types.Panel):
    bl_idname='COURIER_PT_panel'
    bl_space_type='VIEW_3D'
    bl_region_type='UI'
    bl_category='AFTERLIGHT'
    bl_label='사람형 캐릭터 제작'
    def draw(self,context):
        cfg=context.window_manager.courier
        form=self.layout.column()
        form.enabled=_job is None
        fields=['source','output','profile','mode','width','godot']
        if cfg.profile!='courier':
            fields+=['mapping','offset','paired']
        if cfg.profile!='humanoid':
            fields+=['detail','waist_only','travel','addons','crew']
        fields+=['baku']
        if cfg.baku or cfg.paired:
            fields+=['clip']
        if cfg.baku:
            fields+=['frames','shot','baseline']
        for field in fields:
            if field=='detail':
                form.label(text='전령 원본에만 적용')
            row=form.row()
            row.enabled=field!='width' or cfg.mode!='original'
            row.prop(cfg,field)
        form.operator('courier.build',icon='MOD_ARMATURE')
        self.layout.label(text=_message)
        if _last:
            self.layout.operator('courier.open_output',icon='FILE_FOLDER')
        self.layout.label(text='교차 표본과 미실행 항목은 manifest.json 확인')


CLASSES=(CourierSettings,COURIER_OT_build,COURIER_OT_open,COURIER_PT_panel)

def register():
    for cls in CLASSES:
        bpy.utils.register_class(cls)
    bpy.types.WindowManager.courier=bpy.props.PointerProperty(type=CourierSettings)


def unregister():
    if bpy.app.timers.is_registered(poll_job):
        bpy.app.timers.unregister(poll_job)
    del bpy.types.WindowManager.courier
    for cls in reversed(CLASSES):
        bpy.utils.unregister_class(cls)
