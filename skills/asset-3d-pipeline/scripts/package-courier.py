"""Package the workbench without external add-ons, local data or machine paths."""
from pathlib import Path
import sys
from zipfile import ZipFile, ZIP_DEFLATED

def package(target):
    here = Path(__file__).resolve().parent
    files = [here/'courier_workbench'/n for n in
             ('__init__.py', 'motion.py', 'tailor.py', 'worker.py', 'inspect.gd',
              'humanoid.py', 'skeleton.py', 'humanoid.gd','baku_review.py','baku_stage.py')]
    files.append(here/'night_post.py')
    for path in files:
        if path.suffix == '.py':
            compile(path.read_bytes(),str(path),'exec')
    target.parent.mkdir(exist_ok=True,parents=True)
    with ZipFile(target,'x',compression=ZIP_DEFLATED) as archive:
        for path in files:
            archive.write(path,'courier_workbench/'+path.name)
    print(target)

if __name__ == '__main__':
    if len(sys.argv)!=2:
        raise SystemExit('python package-courier.py OUTPUT.zip')
    package(Path(sys.argv[1]))
