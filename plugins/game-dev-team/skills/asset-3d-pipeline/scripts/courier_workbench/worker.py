"""Isolated Blender background entry for a single review candidate."""
import argparse
import hashlib
import importlib.util
import json
import shutil
import subprocess
import sys
import traceback
from pathlib import Path

import addon_utils
import bmesh
import bpy

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0,str(HERE))
if not (HERE/'night_post.py').exists():
    sys.path.insert(1,str(HERE.parent))
import night_post as np
import tailor
import motion

def write(path,data):
    path.write_text(json.dumps(data,ensure_ascii=False,indent=2,allow_nan=False),encoding='utf8')


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def select(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active=obj

def extensions(arm,body,kit,dest):
    plugins={}
    area=next(a for a in bpy.context.screen.areas if a.type=='VIEW_3D')
    region=next(r for r in area.regions if r.type=='WINDOW')
    for name,obj in [('magic_uv',next(m for m in kit if m.name=='NP.Case')),
                     ('looptools',next(m for m in kit if m.name=='NP.Scroll'))]:
        if not importlib.util.find_spec(name):
            plugins[name]='unavailable'
            continue
        if not addon_utils.enable(name,default_set=True,persistent=False):
            raise RuntimeError(name)
        select(obj)
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        with bpy.context.temp_override(area=area,region=region):
            if name=='magic_uv':
                plugins[name]=list(bpy.ops.uv.muv_uvw_box_map())
            else:
                bm=bmesh.from_edit_mesh(obj.data)
                bpy.ops.mesh.select_all(action='DESELECT')
                for v in bm.verts:v.select=v.co.x>.13
                bm.select_flush_mode()
                bmesh.update_edit_mesh(obj.data)
                plugins[name]=list(bpy.ops.mesh.looptools_space())
        bpy.ops.object.mode_set(mode='OBJECT')
        assert plugins[name]==['FINISHED']
    select(arm)
    if importlib.util.find_spec('character_rig_tools'):
        import character_rig_tools as crt
        crt.register()
        plugins['character_rig_tools']={'attach':list(bpy.ops.crt_rig.attach_selected()),'hand':list(bpy.ops.crt_rig.hand_scan()),'check':crt.check_rig(arm,[body]+kit,4)}
        if plugins['character_rig_tools']['check'][0] or plugins['character_rig_tools']['hand']!=['FINISHED']:
            raise RuntimeError(str(plugins))
        crt.unregister()
    else:
        plugins['character_rig_tools']='unavailable'
    if importlib.util.find_spec('livecargo_crew_rig'):
        import livecargo_crew_rig as lc
        lc.register()
        arm[lc.SNAPSHOT_KEY]=json.dumps({b.name:[list(b.head_local),list(b.tail_local),0] for b in arm.data.bones})
        arm[lc.HIERARCHY_KEY]=json.dumps([[b.name,b.parent.name if b.parent else ''] for b in arm.data.bones])
        plugins['livecargo_crew_rig']=lc.check_rig(arm,[body]+kit,4)
        if plugins['livecargo_crew_rig'][0]:
            raise RuntimeError(str(plugins))
        plugins['crewVersion']=lc.bl_info['version']
        if hasattr(lc,'rigcheck'):
            gait=lc.rigcheck.run_check(bpy.context,arm,[body]+kit,
                [bpy.data.actions[n] for n in ['Walk','Run']],candidate=dest.name)
            write(dest/'gait.json',gait)
            plugins['gait']='gait.json'
        lc.unregister()
        del arm[lc.SNAPSHOT_KEY];del arm[lc.HIERARCHY_KEY]
    else:
        plugins['livecargo_crew_rig']='unavailable'
    return plugins


def export(arm,body,kit,dest,plugins):
    select(arm)
    arm.animation_data.action=bpy.data.actions['Idle']
    bpy.context.scene.frame_start=1;bpy.context.scene.frame_end=121
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()
    info={'plugins':plugins,'bones':len(arm.data.bones),'parts':len(kit),'budget':dest.name,'objects':{}}
    for obj in kit:
        bm=bmesh.new();bm.from_mesh(obj.data)
        info['objects'][obj.name]={'tri':sum(len(f.verts)-2 for f in bm.faces),'open':sum(not e.is_manifold for e in bm.edges),'zero':sum(f.calc_area()<1e-12 for f in bm.faces)}
        bm.free()
    for key in ['tri','open','zero']:info[key]=sum(m[key] for m in info['objects'].values())
    print('KIT',info['parts'],info['tri'],info['open'],info['zero'])
    (dest/'check.json').write_text(json.dumps(info,indent=2,ensure_ascii=False),encoding='utf8')
    if info['open'] or info['zero']:
        raise ValueError("Defective kit topology")
    for ar in bpy.context.screen.areas:
        if ar.type=='VIEW_3D':
            v=ar.spaces.active
            v.overlay.show_overlays=False;v.shading.type='MATERIAL'
            v.region_3d.view_distance=2.8
            v.region_3d.view_location=(0,0,.95)
            v.region_3d.view_rotation=(.7071,.7071,0,0)
            v.region_3d.view_perspective='ORTHO'
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(dest/'courier.blend'),compress=True)
    select(kit[0])
    for obj in kit:obj.select_set(True)
    bpy.ops.object.join()
    costume=bpy.context.object
    costume.name='Night Post'
    for i in range(len(costume.material_slots)-1,-1,-1):
        mat=costume.material_slots[i].material
        first=next(j for j,slot in enumerate(costume.material_slots) if slot.material==mat)
        if first!=i:
            for p in costume.data.polygons:
                if p.material_index==i:p.material_index=first
            costume.data.materials.pop(index=i)
    select(arm);costume.select_set(True);body.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(dest/'courier.glb'),export_format='GLB',use_selection=True,
     export_animation_mode='ACTIONS',export_animations=True,export_force_sampling=True,
     export_rest_position_armature=True,export_def_bones=False,export_apply=False,export_yup=True)
    return {k:info[k] for k in ('tri','parts','bones','open','zero')}


def godot(exe,dest,expected=None):
    project=dest/'godot'
    project.mkdir()
    (project/'project.godot').write_text('config_version=5\n',encoding='utf8')
    if expected:
        write(project/'expected.json',expected)
    shutil.copy2(dest/('character.glb' if expected else 'courier.glb'),project/'courier.glb')
    shutil.copy2(HERE/('humanoid.gd' if expected else 'inspect.gd'),project/'inspect.gd')
    for name,params in [('import',['--import']),('play',['--script','res://inspect.gd','--quit-after','30'])]:
        proc=subprocess.run([str(exe),'--headless','--path',str(project),*params],
            stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=150)
        (dest/(name+'.log')).write_bytes(proc.stdout)
        if proc.returncode or (name=='play' and b'PASS' not in proc.stdout.splitlines()):
            raise RuntimeError('Godot '+name+' failed')
    return 'PASS'


def inspect_baku(args,dest,report):
    if not args.baku:
        return
    import baku_review
    generic=report.get('profile')=='humanoid'
    path=dest/('character.blend' if generic else 'courier.blend')
    body=report.get('body','AL_Courier_HandV2_Surface')
    clips=report['output']['clips'] if generic else ['Run']
    if not clips:
        report['baku']={'status':'unmeasured','reason':'no action'}
        return
    try:
        clip=args.review_clip or report.get('adjustedClip') or clips[0]
        action=bpy.data.actions[clip]
        start,end=map(round,action.frame_range)
        frames=sorted(set(round(start+(end-start)*i/9) for i in range(10)))
        if args.review_frames:
            frames=sorted(set(int(v.strip()) for v in args.review_frames.split(',')))
        if not frames or min(frames)<start or max(frames)>end:
            raise ValueError(f'Frames outside {start}..{end} for {clip}')
        targets=None if generic else [body,'NP.Harness','NP.Harness top','NP.Case','NP.Cowl']
        write(dest/'manifest.json',dict(report,baku={'status':'running'}))
        result=baku_review.run(bpy.app.binary_path,args.baku,path,dest/'baku',clip,frames,
                               body=body,baseline=args.baseline,shot=args.review_shot,targets=targets)
        report['baku']=dict(status='review',report='baku/report.json',checks=result['checks'])
    except Exception as exc:
        report['baku']={'status':'failed','reason':str(exc)}
        write(dest/'manifest.json',report)
        raise


def build(args,dest):
    src=args.source.resolve()
    if not src.is_file():
        raise ValueError('Missing source file')
    digest=sha(src)
    courier='fd929f2cbda0aafeeeb9517691464b57dbf027a2e6c13fa5b7ef37847b43ea1b'
    if args.profile=='humanoid' or (args.profile=='auto' and digest!=courier):
        import humanoid
        report=humanoid.process(args,dest,write)
        report.update(id='rig.'+digest[:16],version=dest.name,status='review',source=src.name,
                      sha256=digest,license='Source terms apply. Review only',units='m',
                      mode=args.mode,blender=bpy.app.version_string,godot='unavailable')
        if args.godot:
            report['godot']=godot(args.godot.resolve(),dest,report['output'])
            if not report['output']['clips']:
                report['godot']='STATIC'
            elif 'moving=false' in (dest/'play.log').read_text(encoding='utf8',errors='replace'):
                report['warnings'].append('One or more clips have no detectable bone movement')
                report['godot']='REVIEW'
        report['files']={f:sha(dest/f) for f in ('character.glb','character.blend','inventory.json','intersections.json')}
        inspect_baku(args,dest,report)
        write(dest/'manifest.json',report)
        print('HUMANOID',report['body'],report['output'],report['contactFrames'],report['godot'])
        return
    if digest!=courier:
        raise ValueError('Use the humanoid profile for other sources')
    if src.suffix.lower()!='.glb' or not src.is_file():
        raise ValueError('Expected courier GLB')
    for path in [args.addons,args.crew]:
        if path:
            sys.path.insert(1,str(path.resolve()))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps=30
    bpy.ops.import_scene.gltf(filepath=str(src))
    arms=[obj for obj in bpy.context.scene.objects if obj.type=='ARMATURE']
    if len(arms)!=1 or len(arms[0].data.bones)!=54:
        raise ValueError('Expected the original 54-bone Courier v2')
    arm=arms[0]
    np.validate(arm)
    body=max((m for m in bpy.context.scene.objects if m.type=='MESH' and m.find_armature()==arm),
             key=lambda m:len(m.data.vertices))
    if body.data.shape_keys:
        raise ValueError('Shape keys not supported')
    for obj in list(bpy.context.scene.objects):
        if obj not in [body,arm]:
            bpy.data.objects.remove(obj,do_unlink=True)
    for act in list(bpy.data.actions):
        if act.name not in ['Idle','Run','Walk']:
            bpy.data.actions.remove(act,do_unlink=True)
        else:
            act.use_fake_user=True
    if len(bpy.data.actions)!=3:
        raise ValueError('Missing Idle, Walk or Run')
    report=dict(id='afterlight.courier.night-post.'+args.detail,status='review',source=src.name,
                sha256=sha(src),license='Project review only',version=dest.name,
                units='m',collider=None,godot='unavailable',blender=bpy.app.version_string)
    arm.data.pose_position='REST'
    bpy.context.view_layer.update()
    strength={'original':0.,'light':.5,'full':1.}[args.mode]
    report['mode']=args.mode
    if strength:
        report['shape']=tailor.body_shape(body,arm,args.width)
    kit=np.Kit(arm,args.detail=='travel').build()
    report['strap']=tailor.drape(body,arm,kit,strength,args.waist_only)
    report['waistOnly']=args.waist_only
    for obj in kit:
        tailor.weights(obj,arm,0)
    arm.data.pose_position='POSE'
    bpy.context.view_layer.update()
    if args.travel:
        motion.fit_run(arm,bpy.data.actions['Run'],args.travel)
    report['runOffsetMm']=args.travel
    report['skin']=tailor.guarded_weights(body,arm,0 if args.waist_only else strength*.24)
    report['plugins']=extensions(arm,body,kit,dest)
    sample=motion.intersections(arm,body,['Idle','Walk','Run'])
    write(dest/'intersections.json',sample)
    report['contactFrames']={k:len({f for pairs in v['hits'].values() for f,n in pairs})
                             for k,v in sample['actions'].items()}
    report['kit']=export(arm,body,kit,dest,report['plugins'])
    report['files']={f:sha(dest/f) for f in ['courier.blend','courier.glb','check.json','intersections.json']}
    if args.godot:
        report['godot']=godot(args.godot.resolve(),dest)
    report['reviewFlag']=any(report['contactFrames'].values())
    inspect_baku(args,dest,report)
    write(dest/'manifest.json',report)
    print('RESULT',json.dumps(report,ensure_ascii=False),flush=True)


if __name__=='__main__':
    if not bpy.app.background:
        raise RuntimeError("Use the AFTERLIGHT panel. Worker requires background mode.")
    parser=argparse.ArgumentParser()
    parser.add_argument('--source',type=Path,required=True)
    parser.add_argument('--dest',type=Path,required=True)
    parser.add_argument('--profile',choices=['auto','humanoid','courier'],default='auto')
    parser.add_argument('--mapping',type=Path)
    parser.add_argument('--arm-mm',type=int,default=0,choices=range(0,151))
    parser.add_argument('--paired',action='store_true')
    parser.add_argument('--waist-only',action='store_true')
    parser.add_argument('--baku',type=Path)
    parser.add_argument('--baseline',type=Path)
    parser.add_argument('--review-clip')
    parser.add_argument('--review-frames')
    parser.add_argument('--review-shot',type=int)
    parser.add_argument('--mode',choices=['original','light','full'],default='full')
    parser.add_argument('--detail',choices=['night','travel'],default='night')
    parser.add_argument('--travel',type=int,choices=range(0,101),default=55)
    parser.add_argument('--width',type=float,default=1.)
    for key in ('godot','addons','crew'):
        parser.add_argument('--'+key,type=Path)
    args=parser.parse_args(sys.argv[sys.argv.index('--')+1:])
    if not .94<=args.width<=1.06:
        raise ValueError("Width outside profile")
    dest=args.dest.resolve()
    dest.mkdir(parents=True,exist_ok=False)
    try:
        build(args,dest)
    except Exception:
        (dest/'error.log').write_text(traceback.format_exc(),encoding='utf8')
        raise
