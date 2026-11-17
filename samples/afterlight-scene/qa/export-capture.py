from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from io import BytesIO
import json,base64
root=Path(__file__).resolve().parents[1]
experiment=root.parents[1]/'out/experiments/afterlight-20261117'
data=json.loads((experiment/'capture.json').read_text())
frames=[Image.open(BytesIO(base64.b64decode(x.split(',',1)[1]))).convert('RGB') for x in data['frames']]
preview=root/'preview';preview.mkdir(exist_ok=True)
raw=experiment/'captured-frames';raw.mkdir(exist_ok=True)
for i,f in enumerate(frames):f.save(raw/f'{i:04}.png')
samples=Image.new('RGB',(640,360*8))
for i in range(8):samples.paste(frames[round(i*(len(frames)-1)/7)],(0,i*360))
pal=samples.quantize(colors=128,method=Image.Quantize.MEDIANCUT)
gif=[f.resize((480,270),Image.Resampling.LANCZOS).quantize(palette=pal,dither=Image.Dither.NONE) for i,f in enumerate(frames) if i%3!=2]
gif[0].save(preview/'afterlight.gif',save_all=True,append_images=gif[1:],duration=100,loop=0,optimize=True,disposal=2)
frames[62].save(preview/'scene.png')
font=ImageFont.truetype('C:/Windows/Fonts/malgun.ttf',18)
board=Image.new('RGB',(960,580),'#080e12');draw=ImageDraw.Draw(board)
for i,(file,label) in enumerate([('scene-flat.png','입체 공간 끔'),('scene-depth.png','입체 공간 켬 · 원경 시차 / 표면 조명 / 전경 가림')]):
    im=Image.open(experiment/file).convert('RGB').resize((480,270),Image.Resampling.LANCZOS)
    board.paste(im,(i*480,40));draw.text((i*480+15,10),label,fill='#e4b577',font=font)
for i,n in enumerate([24,65,110]):board.paste(frames[n].resize((320,180)),(i*320,365))
draw.text((15,330),'실제 WebGL 재생 화면 · 이동 / 전투 / 전원 복구',font=font,fill='#dfdfd5')
board.save(preview/'comparison.png')
report={k:v for k,v in data.items() if k!='frames'}
report.update(frameCount=len(frames),gifBytes=(preview/'afterlight.gif').stat().st_size,gifSize=[480,270],gifFps=10,scope='Full WebGL canvas captured at 15 fps. DOM UI excluded. Deterministic playback uses the same model and renderer. GIF is a reduced preview.')
(root/'qa/capture.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps(report,indent=2))
