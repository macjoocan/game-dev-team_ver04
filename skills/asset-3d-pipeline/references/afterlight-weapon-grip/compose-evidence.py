from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
import argparse,json,hashlib
import numpy as np

parser=argparse.ArgumentParser(description='Compose the captures written by verify-viewer.cjs.')
parser.add_argument('--frames',type=Path,required=True)
parser.add_argument('--out',type=Path,default=Path(__file__).resolve().parent)
parser.add_argument('--candidate',type=Path)
parser.add_argument('--font',type=Path)
parser.add_argument('--bold-font',type=Path)
parser.add_argument('--compare-with',type=Path,help='Raw frames from an earlier corrected version.')
args=parser.parse_args()
scratch=args.frames;out=args.out
out.mkdir(parents=True,exist_ok=True)
report=json.loads((scratch/'swap-validation.json').read_text('utf-8'))
assert report['status']=='verified'
candidate=args.candidate or out/Path(report.get('candidateFile','finger-grip.glb')).name
assert report['files']['candidate']==hashlib.sha256(candidate.read_bytes()).hexdigest()
bg='#172022';fg='#ecede3';muted='#b9c8c2'
def font_file(override,default):
    if override:return str(override)
    names=[Path('C:/Windows/Fonts')/default,Path('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'),
           Path('/System/Library/Fonts/AppleSDGothicNeo.ttc')]
    for name in names:
        if name.is_file():return str(name)
    raise ValueError('Use --font and --bold-font to select installed Korean fonts.')
normal_path=font_file(args.font,'malgun.ttf')
bold_path=font_file(args.bold_font or args.font,'malgunbd.ttf')
font=lambda size:ImageFont.truetype(normal_path,size)
bold=lambda size:ImageFont.truetype(bold_path,size)
read=lambda sample,angle,stamp:Image.open(scratch/f'{sample}-{angle}-{stamp}.png').convert('RGB')
W,H=read('source','palm','060').size
edge=18;gap=12;total=2*W+2*edge+gap
camera={'palm':'손바닥 쪽','side':'옆면'}
label={'source':'원본','candidate':'보정'}
def pair(angle,stamp,showtitle=True,marks=False):
    row=Image.new('RGB',(total,H+(89 if showtitle else 47)),bg)
    draw=ImageDraw.Draw(row)
    if showtitle:
        draw.text((edge,8),f'은발 전령의 오른손  /  {camera[angle]}',font=bold(23),fill=fg)
        draw.text((total-edge,14),f'클립 {int(stamp)/100:.2f}초',font=font(18),anchor='ra',fill=fg)
    y=49 if showtitle else 7
    for i,name in enumerate(['source','candidate']):
        x=edge+i*(W+gap)
        caption=label[name] if showtitle else label[name]+'  ·  '+camera[angle]
        draw.text((x,y),caption,font=font(16),fill=muted)
        row.paste(read(name,angle,stamp+('-marked' if marks else '')),(x,y+27))
    return row
def board(stamp):
    image=Image.new('RGB',(total,2*(H+47)+72),bg);d=ImageDraw.Draw(image)
    d.text((edge,6),'은발 전령의 오른손',font=bold(24),fill=fg)
    d.text((total-edge,9),f'클립 {int(stamp)/100:.2f}초',font=font(20),anchor='ra',fill=fg)
    d.text((edge,42),'두 시점을 번갈아 표시합니다.',font=font(13),fill=muted)
    for i,angle in enumerate(['palm','side']):
        r=pair(angle,stamp,False);image.paste(r,(0,66+i*(H+47)))
    return image
metrics={}
for angle in camera:
    for stamp in ['060','065']:
        pair(angle,stamp).save(out/f'{angle}-{stamp}.png')
        a=np.array(read('source',angle,stamp),int);b=np.array(read('candidate',angle,stamp),int)
        changed=np.abs(a-b).max(axis=2)>8
        bgcol=a[0,0];subject=(a!=bgcol).any(axis=2)|(b!=bgcol).any(axis=2)
        metrics[angle+stamp]={'changedPixelsMaxAbsoluteChannelOver8':int(changed.sum()),
              'canvasPixels':int(changed.size),'fractionOfNonBackground':float(changed.sum()/subject.sum())}
        assert changed.sum()>10
markers={}
for angle in camera:
    regular=read('candidate',angle,'065')
    marked=read('candidate',angle,'065-marked')
    delta=np.abs(np.array(marked,int)-np.array(regular,int)).max(axis=2)>8
    markers[angle]=int(delta.sum());assert markers[angle]>10
frames=[board('060'),board('065')]
frames[0].save(out/'finger-grip-comparison.gif',save_all=True,append_images=frames[1:],duration=[850,850],loop=0,disposal=2,optimize=False)
with Image.open(out/'finger-grip-comparison.gif') as im:assert im.n_frames==2
cells=[('source','palm','original-overview','기존 검  ·  기본 폭'),
       ('source','palm','short-overview','새 한손검  ·  기본 폭'),
       ('source','palm','wide-overview','넓은 손잡이  ·  너비와 두께 1.3배'),
       ('source','palm','shield-overview','방패  ·  왼쪽 아래팔 장착')]
equipment=Image.new('RGB',(total,2*(H+47)+58),bg);d=ImageDraw.Draw(equipment)
d.text((edge,9),'은발 전령의 교체 장비',font=bold(24),fill=fg)
for n,(sample,angle,code,title) in enumerate(cells):
    x=edge+(n%2)*(W+gap);y=54+(n//2)*(H+47)
    d.text((x,y),title,font=font(16),fill=muted)
    equipment.paste(read(sample,angle,code),(x,y+27))
equipment.save(out/'equipment-set.png')
hands=Image.new('RGB',(total,2*(H+47)+58),bg);d=ImageDraw.Draw(hands)
d.text((edge,9),'0.65초의 두 검 그립',font=bold(24),fill=fg)
d.text((total-edge,15),'모델 원래 크기 기준',font=font(16),fill=muted,anchor='ra')
for row,angle in enumerate(camera):
    for col,(code,width) in enumerate([('short','35mm'),('wide','45.5mm')]):
        x=edge+col*(W+gap);y=54+row*(H+47)
        d.text((x,y),f'{width} 손잡이  ·  {camera[angle]}',font=font(16),fill=muted)
        hands.paste(read('candidate',angle,code+'-grasp'),(x,y+27))
hands.save(out/'grip-profiles.png')
transparent=pair('side','065')
overlay=ImageDraw.Draw(transparent)
overlay.rectangle((0,0,total,45),fill=bg)
overlay.text((edge,8),'은발 전령의 오른손  /  옆면 · 손잡이 투시',font=bold(23),fill=fg)
overlay.text((total-edge,14),'클립 0.65초',font=font(18),anchor='ra',fill=fg)
for col,sample in enumerate(['source','candidate']):
    transparent.paste(read(sample,'side','065-ghost'),(edge+col*(W+gap),76))
transparent.save(out/'grip-transparent-065.png')
ghostChange=int((np.abs(np.array(read('candidate','side','065-ghost'),int)-np.array(read('candidate','side','065'),int)).max(axis=2)>8).sum())
assert ghostChange>100
if args.compare_with:
    comparison=Image.new('RGB',(total,2*H+162),bg);d=ImageDraw.Draw(comparison)
    d.text((edge,10),'엄지 감기 비교',font=bold(25),fill=fg)
    d.text((total-edge,13),'기존 검  ·  0.65초',font=font(17),fill=fg,anchor='ra')
    for row,(angle,stamp,caption) in enumerate([('palm','065','손바닥 쪽'),('side','065-ghost','옆면 · 손잡이 투시')]):
        y=55+row*(H+52)
        for col,(folder,name) in enumerate([(args.compare_with,'이전 보정'),(scratch,'새 보정')]):
            x=edge+col*(W+gap);d.text((x,y),name+'  ·  '+caption,font=font(16),fill=muted)
            with Image.open(folder/f'candidate-{angle}-{stamp}.png') as render:comparison.paste(render.convert('RGB'),(x,y+28))
    comparison.save(out/'thumb-versions.png')
report.update({'renderedPixelDifference':metrics,'markerPixelChange':markers,'comparedPixels':'Raw WebGL RGB canvases with matching wrist-local orthographic cameras. RGB >8 is an observability check, not a collision measure.',
               'isolatedRegion':'Right/left hand and forearm weighted original surface. Diagnostic plane clips 22 mm behind the wrist in model units.',
               'gifTiming':'0.60 s and 0.65 s source frames held 850 ms each for inspection.',
               'transparentGripPixelChange':ghostChange,
               'previews':['palm-060.png','palm-065.png','side-060.png','side-065.png','finger-grip-comparison.gif','equipment-set.png','grip-profiles.png','grip-transparent-065.png'],
               'gripMeasurements':'Authored model meters before scene scale; widths and lengths are computed from real geometry bounding boxes.'})
(out/'viewer-validation.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print('Pixel differences',metrics,'Markers',markers)
