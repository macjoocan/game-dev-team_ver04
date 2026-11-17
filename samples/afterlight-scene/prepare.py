"""Normalize GPT sheets without repainting their contents. Run from repository root."""
from pathlib import Path
from PIL import Image, ImageDraw
import numpy as np
import json, hashlib

root=Path(__file__).parent
assets=root/'assets'
meta={}
for name,cols,rows,height in [('hero',6,4,102),('enemy',4,2,111)]:
    src=Image.open(assets/'source'/f'{name}.png').convert('RGBA')
    sw,sh=src.size
    frames=[]
    # One scale for the entire sheet: crouching frames must stay crouched.
    base=np.array(src.crop((0,0,round(sw/cols),round(sh/rows))))
    yy,xx=np.where(base[:,:,3]>128)
    scale=height/(yy.max()-yy.min()+1)
    atlas=Image.new('RGBA',(cols*160,rows*144))
    output=assets/name
    output.mkdir(exist_ok=True)
    for i in range(cols*rows):
        col,row=i%cols,i//cols
        left,right=round(col*sw/cols),round((col+1)*sw/cols)
        # GPT's extended baton crosses the nominal third-row cell boundary.
        # Move only that boundary to the actual transparent gap; keep both poses.
        if name=='hero' and i==15: right=1064
        if name=='hero' and i==16: left=1064
        cell=src.crop((left,round(row*sh/rows),right,round((row+1)*sh/rows)))
        arr=np.array(cell)
        arr[:,:,3]=np.where(arr[:,:,3]>128,255,0)
        arr[arr[:,:,3]==0,:3]=0
        cell=Image.fromarray(arr)
        bounds=cell.getbbox()
        cropped=cell.crop(bounds)
        # Shared scale and fixed ground; align body using the cell center.
        small=cropped.resize((round(cropped.width*scale),round(cropped.height*scale)),Image.Resampling.NEAREST)
        frame=Image.new('RGBA',(160,144))
        x=round(80+(left+bounds[0]-(col+.5)*sw/cols)*scale)
        y=132-small.height
        frame.alpha_composite(small,(x,y))
        frames.append(frame)
    # A sheet-wide palette prevents per-frame hue remapping.
    sheet=Image.new('RGBA',(cols*160,rows*144))
    for i,f in enumerate(frames): sheet.paste(f,(i%cols*160,i//cols*144))
    alpha=sheet.getchannel('A')
    quant=sheet.convert('RGB').quantize(colors=64,method=Image.Quantize.MEDIANCUT,dither=Image.Dither.NONE).convert('RGBA')
    quant.putalpha(alpha)
    quant.save(assets/f'{name}.png')
    for i in range(cols*rows):
        quant.crop((i%cols*160,i//cols*144,i%cols*160+160,i//cols*144+144)).save(output/f'{i:02}.png')
    meta[name]={'cols':cols,'rows':rows,'cell':[160,144],'pivot':[80,132],'frames':cols*rows,'scale':scale,'paletteMax':64}

bg=Image.open(assets/'source/environment.png').convert('RGB')
bg.resize((1350,760),Image.Resampling.LANCZOS).save(assets/'environment.webp',quality=94)
architecture=Image.open(assets/'source/architecture.png').convert('RGBA').resize((1350,760),Image.Resampling.LANCZOS)
ar=np.array(architecture);ar[:,:,3]=np.where(ar[:,:,3]>128,255,0);ar[ar[:,:,3]==0,:3]=0
Image.fromarray(ar).save(assets/'architecture.png')
Image.open(assets/'source/city.png').convert('RGB').resize((1350,760),Image.Resampling.LANCZOS).save(assets/'city.webp',quality=92)
prop=Image.open(assets/'source/foreground.png').convert('RGBA')
ar=np.array(prop); ar[:,:,3]=np.where(ar[:,:,3]>128,255,0); ar[ar[:,:,3]==0,:3]=0
prop=Image.fromarray(ar); prop=prop.crop(prop.getbbox()); prop.thumbnail((260,680),Image.Resampling.NEAREST); prop.save(assets/'foreground.png')
(assets/'sprites.json').write_text(json.dumps(meta,indent=2),encoding='utf-8')
manifest={'id':'scene.afterlight','version':2,'status':'review','generator':'built-in GPT imagegen','sourcePolicy':'Six GPT source images including the architecture edit. Five runtime image layers. Reference screenshots are not runtime assets.','license':'Generated output; third-party rights and production suitability not reviewed.','assets':[]}
for p in assets.rglob('*'):
    if p.is_file(): manifest['assets'].append({'id':'afterlight.'+p.relative_to(assets).as_posix().replace('/','.'),'path':p.relative_to(root).as_posix(),'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'bytes':p.stat().st_size})
(root/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')
print(json.dumps(meta,indent=2))
