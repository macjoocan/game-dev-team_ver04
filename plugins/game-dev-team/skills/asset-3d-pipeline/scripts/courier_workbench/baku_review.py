"""Optional Baku 0.7.1 inspection for Character Workbench. Standard library only."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import uuid

HERE=Path(__file__).resolve().parent


def write(path,values):
    path.write_text(json.dumps(values,indent=2,ensure_ascii=False,allow_nan=False),encoding='utf8')


def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def run(blender,ba,src,out,clip,frames,body='',baseline=None,offset=0,shot=None,targets=None):
    """One disposable Blender session per candidate. Store all evidence beside the copy."""
    src,out=Path(src).resolve(),Path(out).resolve()
    if not src.is_file() or src.suffix.lower()!='.blend' or not clip or not frames:
        raise ValueError('Expected .blend input, a clip and frames')
    if not (0<=offset<=150) or len(frames)>200 or any(type(f)!=int for f in frames):
        raise ValueError('Invalid sample plan')
    frames=sorted(set(frames))
    if shot is None:
        shot=frames[len(frames)//2]
    if shot not in frames:
        raise ValueError('Preview frame must be part of the measurement')
    cfg=dict(clip=clip,frames=frames,body=body,offset=offset,shot=shot,targets=targets)
    if baseline:
        baseline=Path(baseline).resolve()
        old=read(baseline/'plan.json')
        if any(cfg[k]!=old[k] for k in ('clip','frames','shot','targets')):
            raise ValueError('Baseline sample plan differs')
    out.mkdir(exist_ok=False,parents=True)
    write(out/'plan.json',cfg)
    session='qa-'+uuid.uuid4().hex[:12]
    def invoke(cmd,name):
        p=subprocess.run(list(map(str,cmd)),capture_output=True,timeout=240,
                         creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        if p.stderr:
            (out/(name+'.stderr.log')).write_bytes(p.stderr)
        (out/(name+'.log')).write_bytes(p.stdout)
        if p.returncode:
            raise RuntimeError(name+' failed: '+(p.stderr or p.stdout).decode('utf8','replace')[-600:])
        return p.stdout
    def call(label,*params):
        return json.loads(invoke([ba,'--session',session,*params],label))
    version=invoke([ba,'--version'],'version').decode().strip()
    invoke([blender,'-b','--factory-startup','--disable-autoexec',src,
            '--python-exit-code','1','-P',HERE/'baku_stage.py','--',out/'plan.json'],'prepare')
    stage=read(out/'stage.json')
    if baseline:
        base_stage=read(baseline/'stage.json')
        if any(base_stage[k]!=stage[k] for k in ('body','proxies')):
            raise ValueError('Different subject or probe names')
    subjects=targets or stage['meshes']
    if set(subjects)-set(stage['meshes']):
        raise ValueError('Mesh missing from candidate')
    if baseline and not targets and sorted(base_stage['meshes'])!=sorted(stage['meshes']):
        raise ValueError('Baseline meshes differ')
    report=dict(version=version,source=src.name,clip=clip,frames=frames,offsetMm=offset,
                sha256=hashlib.sha256(src.read_bytes()).hexdigest(),checks={},status='review')
    if baseline:
        report['baselineHash']=read(baseline/'report.json')['sha256']
    try:
        call('open','session.open','--path',str(out/'stage.blend'))
        for tag,objects in [('mesh',subjects),('contact',stage['proxies'])]:
            if not objects or tag=='contact' and len(objects)<2:
                report['checks'][tag]={'status':'unmeasured'}
                continue
            args=['lint','--frames',json.dumps(frames),'--include-static',
                  '--objects',json.dumps(objects,ensure_ascii=False),'--top','100']
            name=tag+'-base.json'
            # A dense UV sweep can exceed Baku's baseline cap. Keep the entire sweep
            # as raw evidence, but compare the same review frame for both meshes.
            full=call(tag,*args)
            if tag=='mesh':
                args[2]=json.dumps([shot])
            call(tag+'-snapshot',*args,'--save-baseline',str(out/name))
            record={'status':'measured','errors':full['errors'],'warnings':full['warnings'],
                    'baselineFrames':[shot] if tag=='mesh' else frames,
                    'kinds':sorted(set(f['kind'] for f in full['findings']))}
            if baseline:
                delta=call(tag+'-delta',*args,'--baseline',str(baseline/name))
                record['newOrWorse']={'errors':delta['errors'],'warnings':delta['warnings']}
            report['checks'][tag]=record
        code='for (const n of '+json.dumps(stage['proxies'])+') {D.objects.get(n).hide_render=true;} return C.scene.name;'
        call('hide','script.run','--code',code)
        lower,upper=(base_stage if baseline else stage)['box']
        center=[(a+b)/2 for a,b in zip(lower,upper)]
        size=max(b-a for a,b in zip(lower,upper))
        views=[]
        for name,delta in [('front',(.18,-2.13,.10)),('side',(2.09,-.55,.08)),('back',(-.18,2.13,.10))]:
            view=dict(location=[c+size*k for c,k in zip(center,delta)],target=center,lens=57)
            result=call(name,'render.frame','--frame',shot,'--engine','CYCLES','--device','CPU',
                        '--samples','6','--width','424','--height','512','--view',json.dumps(view),
                        '--path',str(out/(name+'.png')),'--attach','none')
            stats=result.get('stats',{})
            if stats.get('is_blank') or stats.get('max_luma',1)<.04 or not (out/(name+'.png')).exists():
                raise RuntimeError('Unusable preview '+name)
            views.append({'name':name,'view':view,'stats':stats})
        report['previews']=views
    finally:
        call('close','session.shutdown')
    write(out/'report.json',report)
    print('BAKU',out.name,report['checks'],flush=True)
    return report


if __name__=='__main__':
    p=argparse.ArgumentParser()
    for k in ['blender','ba','src','out','clip']:
        p.add_argument('--'+k,required=True)
    p.add_argument('--frames',nargs='+',type=int,required=True)
    p.add_argument('--body',default='')
    p.add_argument('--targets',nargs='+')
    p.add_argument('--shot',type=int)
    p.add_argument('--baseline')
    p.add_argument('--offset',type=int,default=0)
    run(**vars(p.parse_args()))
