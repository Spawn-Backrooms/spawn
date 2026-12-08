#!/usr/bin/env python3
"""Build a portable contact sheet with the family shell and occupied cutaway.
Use one explicit candidate image per panel; no auto-picking arbitrary renders.
"""
import argparse
from pathlib import Path
from io import BytesIO
import subprocess
from PIL import Image, ImageDraw, ImageFont, ImageOps

packet_root = Path(__file__).resolve().parent
labels = {
    "acoustic":("Acoustic","BEND-19 / DOGEAR-13","backroom_07_acoustic"),
    "amphitheater":("Amphitheater","CONTRARY-33 / PETTY-25","backroom_08_amphitheater"),
    "galley":("Galley","DAYBREAK-58 / EMBER-51","backroom_09_galley"),
    "observatory":("Observatory","CHALKMARK-65 / FLYPOST-22","backroom_10_observatory"),
    "arena":("Arena","ROUNDBELL-75 / SIGHTLINE-73","backroom_11_arena"),
}
a = argparse.ArgumentParser(description=__doc__)
a.add_argument("out",type=Path)
for key in labels:
    a.add_argument(f"--{key}",nargs=2,metavar=("SHELL","CUTAWAY"),required=True)
args = a.parse_args()
bg, ink, muted, mint = "#131c18","#f4f1e8","#aebcb2","#4cffa9"
W, H = 1480, 1640
im=Image.new("RGB",(W,H),bg)
draw=ImageDraw.Draw(im)
def font(size):
    return ImageFont.truetype("DejaVuSans.ttf",size)
def label(pos,string,size,color):
    draw.text(pos,string,font=font(size),fill=color)
label((50,38),"SPAWN OBSERVATORY  /  DESIGN INPUTS",21,mint)
label((50,72),"Five family proposals",49,ink)
label((52,139),"Shell and occupied cutaway  ·  Not approved for production",22,muted)
label((340,189),"EXTERIOR",18,mint)
label((901,189),"OCCUPIED CUTAWAY",18,mint)
for i,(key,(name,source,directory)) in enumerate(labels.items()):
    top = 221 + i*278
    draw.line((50,top,W-50,top),fill="#395047",width=1)
    label((50,top+30),f"0{i+1}",20,mint)
    label((50,top+62),name,32,ink)
    label((51,top+110),source,14,muted)
    for off, entry in enumerate(getattr(args,key)):
        p = (packet_root/directory/entry).resolve()
        if not p.is_relative_to(packet_root/directory):
            raise ValueError("Preview must come from its packet")
        src = p if p.suffix.lower()!=".svg" else BytesIO(subprocess.check_output(
            ["inkscape", str(p), "--export-type=png", "--export-filename=-", "--export-width=1044"],
            stderr=subprocess.DEVNULL))
        with Image.open(src) as inp:
            pic=ImageOps.contain(inp.convert("RGB"),(522,235),Image.Resampling.LANCZOS)
        x=340+off*561+(522-pic.width)//2
        y=top+14+(235-pic.height)//2
        im.paste(pic,(x,y))
im.save(args.out,quality=94,optimize=True)
