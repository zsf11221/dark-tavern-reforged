"""Paint an original illustrated tile atlas for Gothic fixtures."""
from pathlib import Path
from random import Random
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parents[1]
atlas = Image.new('RGBA', (32 * 6, 32))
palettes = [
    ('#262131','#564752','#887473','#b1a585'),
    ('#252635','#444253','#746277','#a98da1'),
    ('#2e2021','#513831','#9b6251','#d38b56'),
    ('#232632','#3b4d5e','#6386a2','#a7c2cf'),
    ('#2d2632','#55485e','#947c8c','#c1a2a0'),
    ('#192731','#34495c','#5fd9db','#e4ffff'),
]

for n,(dark,face,edge,light) in enumerate(palettes):
    tile=Image.new('RGBA',(32,32))
    d=ImageDraw.Draw(tile)
    d.ellipse((2,24,29,30),fill=(11,7,15,133))
    if n==0: # chained stone pillar
        d.polygon([(6,26),(6,23),(10,21),(10,7),(7,5),(7,3),(24,3),(24,5),(21,7),(21,21),(25,23),(25,26)], fill=dark)
        d.rectangle((11,7,19,21),fill=face)
        d.line([(11,7),(11,21),(7,24),(23,24)],fill=edge,width=1)
        d.line([(13,8),(13,19)],fill=edge,width=2)
        d.rectangle((8,3,23,4),fill=edge)
        for x,y in [(13,10),(17,13),(12,16),(17,19)]:
            d.ellipse((x,y,x+5,y+2),outline=light)
    elif n==1: # closed sarcophagus
        d.polygon([(5,15),(12,4),(20,4),(26,15),(21,27),(10,27)],fill=dark)
        d.polygon([(6,13),(12,4),(19,4),(24,13),(20,23),(10,23)],fill=face)
        d.line([(6,13),(12,4),(19,4),(24,13),(20,23),(10,23),(6,13)],fill=edge)
        d.polygon([(12,9),(18,9),(21,14),(18,20),(12,20),(9,14)],fill=dark)
        d.line([(15,10),(15,19)],fill=light,width=2)
        d.line([(11,13),(19,13)],fill=edge,width=2)
    elif n==2: # iron brazier
        d.polygon([(6,15),(10,21),(13,22),(11,28),(20,28),(18,22),(22,20),(27,15)],fill=face)
        d.line([(7,15),(26,15),(22,19),(11,19),(7,15)],fill=edge,width=2)
        d.line([(12,27),(16,21),(20,27)],fill=edge)
        for x,y in [(12,13),(15,11),(21,14),(17,15),(10,15)]:
            d.line([(x,y),(x+2,y-3)],fill=light,width=2)
    elif n in (3,4): # fractured frozen arch and Gothic arched shrine
        d.polygon([(5,27),(5,17),(7,10),(12,5),(16,2),(20,6),(25,10),(27,17),(27,27)],fill=dark)
        d.line([(8,26),(8,16),(10,11),(16,4),(22,11),(24,16),(24,26)],fill=face,width=4)
        d.line([(8,26),(8,16),(10,11),(16,4),(22,11),(24,16),(24,26)],fill=edge)
        d.line([(10,25),(10,17),(13,12),(16,9),(19,12),(22,17),(22,25)],fill=light)
        if n==4:
            d.line([(16,12),(16,24)],fill=edge,width=2)
            d.line([(13,17),(19,17)],fill=light,width=2)
        else:
            for x,y in [(8,20),(21,13),(18,24)]:
                d.polygon([(x-2,y+3),(x,y-2),(x+2,y+2)],fill=light)
    else: # faceted crystal and carved pedestal
        d.polygon([(2,25),(7,22),(26,22),(30,25),(27,29),(5,29)],fill=dark)
        d.polygon([(4,24),(9,21),(23,21),(28,24),(24,27),(7,27)],fill=face)
        d.line([(4,24),(9,21),(23,21),(28,24)],fill=edge)
        d.polygon([(16,1),(23,8),(22,17),(17,22),(10,18),(9,10)],fill=edge)
        d.polygon([(16,1),(18,9),(17,17),(16,21),(10,14),(9,10)],fill='#4689bc')
        d.polygon([(16,1),(21,8),(18,10),(13,8)],fill=light)
        d.polygon([(21,8),(22,13),(17,21),(18,10)],fill='#a4f8ed')
        d.line([(16,3),(18,10),(17,18)],fill=light)
        d.polygon([(8,14),(12,17),(11,23),(6,23),(5,18)],fill='#54a9ba')
        d.polygon([(23,14),(26,17),(26,22),(20,24),(21,18)],fill='#52a7bd')
    rng=Random(824+n*15)
    if n!=5:
        for _ in range(27):
            x,y=rng.randrange(5,26),rng.randrange(6,26)
            color=tile.getpixel((x,y))
            if color[3]==255 and color[:3] not in [(0,0,0)]:
                d.point((x,y),face if rng.random()<.7 else edge)
    atlas.alpha_composite(tile,(32*n,0))

atlas.save(root / 'assets' / 'vault-props.png')
