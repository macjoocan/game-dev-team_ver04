"""Generic entry points over the preserved Crew Rig editing implementation.

New namespace allows installation beside LIVE CARGO. Registration-time adapters
keep the original edit/compare/probe implementation together in the fork.
"""
import importlib,json,os,re,uuid
import bpy
from bpy.props import BoolProperty,EnumProperty,PointerProperty,StringProperty
from mathutils import Vector
from mathutils.kdtree import KDTree

def core():
    return importlib.import_module(__package__)

def arm_from(obj):
    if obj and obj.type=='ARMATURE':return obj
    if obj and obj.type=='MESH':
        return next((m.object for m in obj.modifiers if m.type=='ARMATURE' and m.object),None) or (obj.parent if obj.parent and obj.parent.type=='ARMATURE' else None)
    return None

def meshes_for(scene,arm):
    return sorted([o for o in scene.objects if o.type=='MESH' and (arm_from(o)==arm or (o.parent==arm and o.parent_type=='BONE'))],key=lambda o:-len(o.data.vertices))

def find_rig(context):
    c=core();settings=getattr(context.scene,'crt_rig',None)
    target=getattr(settings,'target',None) if settings else None
    arm=target if target and target.name in context.scene.objects else arm_from(context.active_object)
    if arm and c.SNAPSHOT_KEY in arm:return arm,meshes_for(context.scene,arm)
    candidates=[o for o in context.scene.objects if o.type=='ARMATURE' and c.SNAPSHOT_KEY in o]
    return (candidates[0],meshes_for(context.scene,candidates[0])) if len(candidates)==1 else (None,[])

def mirror_name(name):
    for a,b in [('Left','Right'),('left','right'),('LJ_','RJ_')]:
        for src,dst in [(a,b),(b,a)]:
            if src in name:return name.replace(src,dst,1)
    for a,b in [('.L','.R'),('_L','_R'),('.l','.r'),('_l','_r')]:
        if name.endswith(a):return name[:-len(a)]+b
        if name.endswith(b):return name[:-len(b)]+a
    for a,b in [('L_','R_'),('l_','r_')]:
        if name.startswith(a):return b+name[len(a):]
        if name.startswith(b):return a+name[len(b):]
    return None

def mirror_axis(arm,context=None):
    context=context or bpy.context
    value=context.scene.crt_rig.mirror_axis
    if value!='AUTO':return 'XYZ'.index(value)
    delta=Vector()
    for b in arm.data.bones:
        partner=arm.data.bones.get(mirror_name(b.name) or '')
        if partner:
            d=b.head_local-partner.head_local
            for i in range(3):delta[i]+=abs(d[i])
    return max(range(3),key=lambda i:delta[i])

def reflected(v,axis):
    result=Vector(v);result[axis]*=-1;return result

def action_paths(action):
    curves=list(getattr(action,'fcurves',[]) or [])
    for layer in getattr(action,'layers',[]):
        for strip in layer.strips:
            for bag in strip.channelbags:curves.extend(bag.fcurves)
    return {m.group(1) for f in curves if (m:=re.match(r'pose\.bones\["([^"\\]+)"\]',f.data_path))}

def register_action(arm,action,copy=False):
    c=core();names=action_paths(action)
    if not names or not names.issubset(set(arm.data.bones.keys())):raise ValueError('동작의 뼈 이름이 대상 리그와 맞지 않습니다')
    owner=arm.get('crt_uuid') or str(uuid.uuid4());arm['crt_uuid']=owner
    # Never steal another character's action ownership.
    if copy or (action.get('crt_owner') and action['crt_owner']!=owner):action=action.copy()
    action[c.TAKE_KEY]=action.name.split('|')[-1];action[c.EXPORT_KEY]=True
    action['crt_rig']=arm.name;action['crt_owner']=owner;action.use_fake_user=True
    return action

def rig_actions(arm):
    c=core();owner=arm.get('crt_uuid')
    return [a for a in bpy.data.actions if a.get(c.TAKE_KEY) is not None and ((owner and a.get('crt_owner')==owner) or (not a.get('crt_owner') and a.get('crt_rig')==arm.name))]

def attach(context,arm,source=''):
    c=core()
    if context.mode!='OBJECT':bpy.ops.object.mode_set(mode='OBJECT')
    context.view_layer.objects.active=arm;arm.select_set(True)
    if c.SNAPSHOT_KEY not in arm:
        bpy.ops.object.mode_set(mode='EDIT')
        snap={b.name:[list(b.head),list(b.tail),b.roll] for b in arm.data.edit_bones}
        bpy.ops.object.mode_set(mode='OBJECT')
        arm[c.SNAPSHOT_KEY]=json.dumps(snap)
        arm[c.HIERARCHY_KEY]=json.dumps([[b.name,b.parent.name if b.parent else ''] for b in arm.data.bones])
        arm[c.SOURCE_KEY]=source or bpy.data.filepath or (arm.name+'.blend')
        arm['crt_uuid']=str(uuid.uuid4())
        actions=[]
        if arm.animation_data:
            if arm.animation_data.action:actions.append(arm.animation_data.action)
            for track in arm.animation_data.nla_tracks:
                actions.extend(s.action for s in track.strips if s.action)
        for a in set(actions):register_action(arm,a)
        c.make_ghost(context,arm,meshes_for(context.scene,arm))
    context.scene.crt_rig.target=arm
    c.apply_ghost(context)
    return arm

class CRT_OT_attach(bpy.types.Operator):
    bl_idname='crt_rig.attach_selected';bl_label='선택한 리그로 작업 시작';bl_options={'REGISTER','UNDO'}
    def execute(self,context):
        arm=context.scene.crt_rig.target or arm_from(context.active_object)
        if not arm or arm.name not in context.scene.objects:
            self.report({'ERROR'},'현재 씬의 아마추어 또는 스킨 메시를 선택하세요');return {'CANCELLED'}
        attach(context,arm);self.report({'INFO'},f'{arm.name}: 편집 기준과 원본 비교 저장');return {'FINISHED'}

class CRT_OT_import_model(bpy.types.Operator):
    bl_idname='crt_rig.import_model';bl_label='모델·씬 불러오기';bl_options={'REGISTER','UNDO'}
    def execute(self,context):
        c=core();settings=context.scene.crt_rig;path=bpy.path.abspath(settings.source_path)
        if not os.path.isfile(path):self.report({'ERROR'},'파일을 찾을 수 없습니다');return {'CANCELLED'}
        ext=os.path.splitext(path)[1].lower();previous=context.window.scene;before=set(bpy.data.actions)
        include_all=settings.blend_all_actions
        if ext not in ('.fbx','.glb','.gltf','.blend'):
            self.report({'ERROR'},'FBX, GLB, glTF, Blend를 지원합니다');return {'CANCELLED'}
        try:
            if ext=='.blend':
                with bpy.data.libraries.load(path,link=False) as (src,dst):
                    if settings.blend_scene:
                        if settings.blend_scene not in src.scenes:raise ValueError('파일에 해당 씬이 없습니다')
                        dst.scenes=[settings.blend_scene]
                    elif len(src.scenes)==1:dst.scenes=list(src.scenes)
                    else:raise ValueError('Blend 씬 이름을 지정하세요: '+', '.join(src.scenes))
                    if include_all:dst.actions=list(src.actions)
                scenes=[s for s in dst.scenes if s and any(o.type=='ARMATURE' for o in s.objects)]
                if len(scenes)!=1:raise ValueError('리그가 있는 씬이 여러 개이거나 없습니다. Blend 씬 이름을 지정하세요')
                scene=scenes[0]
            else:
                scene=bpy.data.scenes.new('Character_'+os.path.splitext(os.path.basename(path))[0]);context.window.scene=scene
                if ext=='.fbx':bpy.ops.import_scene.fbx(filepath=path,automatic_bone_orientation=False,ignore_leaf_bones=False)
                else:bpy.ops.import_scene.gltf(filepath=path)
            context.window.scene=scene;scene.crt_rig.source_path=path
            if hasattr(scene,'blendermcp_server_running'):
                srv=getattr(bpy.types,'blendermcp_server',None);scene.blendermcp_server_running=bool(srv and srv.running)
            arms=[o for o in scene.objects if o.type=='ARMATURE' and not o.get(c.GHOST_KEY)]
            if len(arms)!=1:
                self.report({'WARNING'},'불러왔습니다. 대상 리그를 선택하고 작업 시작을 누르세요');return {'FINISHED'}
            arm=arms[0]
            if arm.get('crt_uuid') and any(o!=arm and not o.get(c.GHOST_KEY) and o.get('crt_uuid')==arm['crt_uuid'] for o in bpy.data.objects):
                arm['crt_uuid']=str(uuid.uuid4())
            arm=attach(context,arm,path)
            for action in set(bpy.data.actions)-before:
                if action_paths(action).issubset(set(arm.data.bones.keys())) and action_paths(action):register_action(arm,action)
            actions=rig_actions(arm)
            if actions:
                a=next((a for a in actions if 'idle' in a.name.lower()),actions[0]);c.assign_action(arm,a);scene.crt_rig.action=a.name
                scene.frame_start=int(a.frame_range[0]);scene.frame_end=int(a.frame_range[1]);scene.frame_set(scene.frame_start)
            self.report({'INFO'},f'{os.path.basename(path)}: 리그 {len(arm.data.bones)}개 뼈');return {'FINISHED'}
        except Exception as exc:
            context.window.scene=previous;self.report({'ERROR'},str(exc));return {'CANCELLED'}

class CRT_OT_add_action(bpy.types.Operator):
    bl_idname='crt_rig.add_action';bl_label='이 동작을 편집 목록에 추가';bl_options={'REGISTER','UNDO'}
    def execute(self,context):
        arm,_=find_rig(context);a=context.scene.crt_rig.extra_action
        if not arm or not a:return {'CANCELLED'}
        try:a=register_action(arm,a,copy=True)
        except ValueError as e:self.report({'ERROR'},str(e));return {'CANCELLED'}
        context.scene.crt_rig.action=a.name;return {'FINISHED'}

class CRT_OT_mirror_bones_generic(bpy.types.Operator):
    bl_idname='crt_rig.mirror_bones_generic';bl_label='선택 뼈를 반대쪽에 복사';bl_options={'REGISTER','UNDO'}
    def execute(self,context):
        arm,_=find_rig(context)
        if not arm or arm.mode!='EDIT':self.report({'ERROR'},'뼈 편집 모드에서 한쪽 뼈를 선택하세요');return {'CANCELLED'}
        axis=mirror_axis(arm,context);bones=arm.data.edit_bones
        selected=[b for b in bones if b.select or b.select_head or b.select_tail]
        saved=[(b.name,b.head.copy(),b.tail.copy()) for b in selected]
        for name,head,tail in saved:
            dst=bones.get(mirror_name(name) or '')
            if dst and dst.name not in {b.name for b in selected}:dst.head=reflected(head,axis);dst.tail=reflected(tail,axis)
        return {'FINISHED'}

def mirror_weights(self,context):
    arm,meshes=find_rig(context)
    if not arm:return {'CANCELLED'}
    if context.mode!='OBJECT':bpy.ops.object.mode_set(mode='OBJECT')
    from .hand import side_of
    axis=mirror_axis(arm,context)
    left=[b.head_local[axis] for b in arm.data.bones if side_of(b.name)=='L']
    sign=(1 if not left or sum(left)>=0 else -1)*(1 if self.direction=='L2R' else -1)
    tol=context.scene.crt_rig.mirror_tolerance_cm/100;reports=[]
    for mesh in meshes:
        transform=arm.matrix_world.inverted()@mesh.matrix_world
        points={v.index:transform@v.co for v in mesh.data.vertices}
        ids=[i for i,p in points.items() if p[axis]*sign>=-1e-6]
        if not ids:continue
        saved={i:[(mesh.vertex_groups[g.group].name,g.weight) for g in mesh.data.vertices[i].groups if g.weight>0] for i in ids}
        tree=KDTree(len(ids))
        for i in ids:tree.insert(points[i],i)
        tree.balance();count=0
        for i,p in points.items():
            if p[axis]*sign>=-1e-6:continue
            target=reflected(p,axis);co,source,_=tree.find(target)
            if source is None or (arm.matrix_world.to_3x3()@(co-target)).length>tol or not saved[source]:continue
            for g in list(mesh.data.vertices[i].groups):mesh.vertex_groups[g.group].remove([i])
            for name,w in saved[source]:
                name=mirror_name(name) or name;group=mesh.vertex_groups.get(name) or mesh.vertex_groups.new(name=name);group.add([i],w,'REPLACE')
            count+=1
        reports.append(f'{mesh.name}: {count}정점')
    self.report({'INFO'},' / '.join(reports));return {'FINISHED'}

class CRT_OT_export_glb(bpy.types.Operator):
    bl_idname='crt_rig.export_glb';bl_label='GLB 내보내기'
    def execute(self,context):
        import io_scene_gltf2
        c=core();arm,meshes=find_rig(context);s=context.scene.crt_rig
        if not arm:return {'CANCELLED'}
        if context.mode!='OBJECT':bpy.ops.object.mode_set(mode='OBJECT')
        errors,notes=c.check_rig(arm,meshes,s.max_influence)
        if errors:self.report({'ERROR'},errors[0]);return {'CANCELLED'}
        folder=bpy.path.abspath(s.export_dir) if s.export_dir else c.DEFAULT_EXPORT_DIR;os.makedirs(folder,exist_ok=True)
        base=os.path.splitext(os.path.basename(arm[c.SOURCE_KEY]))[0]+(s.export_suffix.strip() or '_edit')
        out=os.path.join(folder,base+'.glb');idx=1
        while os.path.exists(out):out=os.path.join(folder,base+f'_{idx:02d}.glb');idx+=1
        ad=arm.animation_data or arm.animation_data_create();active=ad.action;slot=ad.action_slot;tracks=[]
        states=[(t,t.mute) for t in ad.nla_tracks];selection=list(context.selected_objects);obj=context.active_object
        try:
            ad.action=None
            for t,_ in states:t.mute=True
            for a in rig_actions(arm) if s.include_actions else []:
                if not a.get(c.EXPORT_KEY,True):continue
                track=ad.nla_tracks.new();track.name=a[c.TAKE_KEY]
                strip=track.strips.new(a[c.TAKE_KEY],int(a.frame_range[0]),a)
                if a.slots:strip.action_slot=a.slots[0]
                tracks.append(track)
            for o in context.scene.objects:o.select_set(o==arm or o in meshes)
            context.view_layer.objects.active=arm
            fmt=next(i[0] for i in io_scene_gltf2.get_format_items(context.scene,context) if '.glb' in i[1].lower())
            bpy.ops.export_scene.gltf(filepath=out,export_format=fmt,use_selection=True,use_active_scene=True,export_animations=bool(tracks),export_animation_mode='NLA_TRACKS')
        finally:
            for t in tracks:ad.nla_tracks.remove(t)
            for t,mute in states:t.mute=mute
            ad.action=active
            if active and slot:ad.action_slot=slot
            for o in context.scene.objects:o.select_set(o in selection)
            context.view_layer.objects.active=obj
        s.last_export=out;self.report({'INFO'},out);return {'FINISHED'}

def draw_main(self,context):
    c=core();s=context.scene.crt_rig;layout=self.layout
    layout.prop(s,'source_path',text='FBX / GLB / Blend')
    if s.source_path.lower().endswith('.blend'):
        layout.prop(s,'blend_scene',text='Blend 씬 이름(선택)')
        layout.prop(s,'blend_all_actions')
    layout.operator('crt_rig.import_model',icon='IMPORT')
    layout.separator();layout.prop(s,'target',text='대상 리그');layout.operator('crt_rig.attach_selected',icon='ARMATURE_DATA')
    arm,meshes=find_rig(context)
    if not arm:return
    layout.label(text=f'{arm.name}: {len(arm.data.bones)}뼈 / {len(meshes)}메시')
    layout.prop(s,'mirror_axis',text='좌우 축');layout.label(text='사용 축: '+'XYZ'[mirror_axis(arm,context)])
    layout.operator('crt_rig.mirror_bones_generic')
    if mirror_axis(arm,context)!=0:layout.label(text='Y/Z 대칭: 위 복사 버튼 사용',icon='INFO')
    layout.prop(s,'extra_action',text='추가 동작');layout.operator('crt_rig.add_action')
    layout.operator('crt_rig.export_glb',icon='EXPORT')
    layout.label(text='상세 편집·손가락·검사는 아래 패널')

_prepared=False
def prepare():
    global _prepared
    if _prepared:return
    _prepared=True;c=core()
    c.find_rig=find_rig;c.mirror_name=mirror_name;c.rig_actions=rig_actions
    c.CRT_PT_main.draw=draw_main;c.CRT_PT_main.bl_label='범용 캐릭터 리그 도구'
    c.CRT_OT_mirror_weights.execute=mirror_weights
    c.CRT_OT_export.bl_label='FBX 내보내기'
    c.GUIDE_STEPS=(
        ('1. 불러오기',['FBX / GLB / Blend 파일을 고르고 [모델·씬 불러오기]','Blend에 씬이 여럿이면 씬 이름을 지정']),
        ('2. 기존 모델',['대상 리그를 고르고 [선택한 리그로 작업 시작]','현재 씬의 스킨 메시에서도 시작 가능']),
        ('3. 편집',['아래 패널에서 뼈·가중치·동작 편집','Y/Z 대칭은 [선택 뼈를 반대쪽에 복사] 사용']),
        ('4. 손가락',['손가락 뼈가 있는 리그에서 손 패널 사용','자동 맞춤 후에는 손 자세를 직접 확인']),
        ('5. 저장',['작업 중인 씬은 Blender의 다른 이름으로 저장','엔진 전달은 점검 후 GLB 또는 FBX 내보내기']))
    c.CRT_RigSettings.__annotations__.update({
        'target':PointerProperty(name='대상 리그',type=bpy.types.Object,poll=lambda self,o:o.type=='ARMATURE'),
        'blend_scene':StringProperty(name='Blend 씬 이름'),
        'blend_all_actions':BoolProperty(name='파일의 호환 동작도 가져오기',default=False,description='선택한 리그와 뼈 이름이 맞는 동작을 모두 등록합니다. 다른 캐릭터의 동작이 섞인 파일에서는 끄세요'),
        'mirror_axis':EnumProperty(name='좌우 축',items=[(s,s,'') for s in ('AUTO','X','Y','Z')],default='AUTO'),
        'extra_action':PointerProperty(name='추가 동작',type=bpy.types.Action)})
    # Blender native edit/paint mirroring is X-only; explicit copy supports all axes.
    for cls in (c.CRT_OT_edit_bones,c.CRT_OT_weight_paint):
        def wrapper(original):
            def execute(self,context):
                arm,_=find_rig(context);s=context.scene.crt_rig;enabled=s.mirror
                try:
                    if arm and mirror_axis(arm,context)!=0:s.mirror=False
                    return original(self,context)
                finally:s.mirror=enabled
            return execute
        cls.execute=wrapper(cls.execute)

classes=(CRT_OT_attach,CRT_OT_import_model,CRT_OT_add_action,CRT_OT_mirror_bones_generic,CRT_OT_export_glb)
def register():
    for cls in classes:bpy.utils.register_class(cls)
def unregister():
    for cls in reversed(classes):bpy.utils.unregister_class(cls)
