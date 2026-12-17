"""Builds the README art in docs/assets/ from the pet source frames. Run: python3 scripts/pet/build_readme_art.py (needs Pillow)."""
import sys
from pathlib import Path
from PIL import Image
root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2]; out = root/"docs/assets"
F = root/"scripts/pet/frames"
def frames(folder, idx): return [Image.open(F/folder/f"{i}.png").convert("RGBA") for i in idx]
def save_gif(imgs, ms, path, scale, box):
    big = [im.crop(box).resize(((box[2]-box[0])*scale,(box[3]-box[1])*scale), Image.NEAREST) for im in imgs]
    pal = []
    for im in big:
        p = im.convert("RGB").quantize(colors=255, method=Image.Quantize.MEDIANCUT)
        p.paste(255, mask=im.getchannel("A").point(lambda a: 255 if a < 128 else 0))
        pal.append(p)
    pal[0].save(path, save_all=True, append_images=pal[1:], duration=ms, loop=0, transparency=255, disposal=2, optimize=False)

# union bbox across every frame used, padded to a square
poses = {"idle":("idle",[0,1,2,3,4],1250),"fly":("fly",list(range(7)),840),"greet":("greet",list(range(7)),1050),
         "thinking":("thinking",[0,1,2,3,4],1500),"working":("laptop",list(range(6)),900),
         "celebrate":("celebrate",list(range(7)),1100),"sleep":("sleep",[2,3,4,5],2400),"petted":("petted",list(range(7)),1200)}
allf = {k:frames(f,i) for k,(f,i,_) in poses.items()}
x0=y0=999; x1=y1=0
for fs in allf.values():
    for im in fs:
        b = im.getbbox(); x0,y0,x1,y1 = min(x0,b[0]),min(y0,b[1]),max(x1,b[2]),max(y1,b[3])
s = max(x1-x0, y1-y0) + 4; cx=(x0+x1)//2; cy=(y0+y1)//2
box = (cx-s//2, cy-s//2, cx-s//2+s, cy-s//2+s); print("box", box)

# hero logo: greet once then idle, looped
hero = allf["greet"] + allf["idle"]*2
ms = [150]*7 + [250]*10
save_gif(hero, ms, out/"mimo.gif", 3, box)
# static logo
allf["greet"][3].crop(box).resize((s*4,s*4), Image.NEAREST).save(out/"mimo.png")
# pose gallery
for k,(f,i,loop) in poses.items():
    save_gif(allf[k], loop//len(i), out/f"pose-{k}.gif", 2, box)
