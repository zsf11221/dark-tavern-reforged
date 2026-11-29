"""Paint the original 16px modular masonry atlas. Requires Pillow."""
from pathlib import Path
from random import Random
from PIL import Image, ImageDraw

# Stone, shadow, edge, inlay, accent. Each row has a floor and a wall variant.
PALETTES = [
    ('#3d3a43', '#211e27', '#554d56', '#514750', '#745b68'),
    ('#45424c', '#202330', '#5f5965', '#464452', '#807e8b'),
    ('#423746', '#251d2d', '#5c4b59', '#66606c', '#837298'),
    ('#4b4544', '#26202a', '#63574f', '#6e4a47', '#a47460'),
    ('#453538', '#271c22', '#62464a', '#765647', '#a37856'),
    ('#384044', '#1c292d', '#515c54', '#536346', '#82936d'),
    ('#3b495a', '#1c2639', '#576b7f', '#527383', '#7e9bac'),
    ('#49323e', '#2e192a', '#624751', '#763c4d', '#9d6878'),
    ('#39334a', '#201b30', '#584969', '#554674', '#78659e'),
    ('#413345', '#241927', '#5e4b59', '#634553', '#986980'),
]

atlas = Image.new('RGB', (16 * 12, 16 * len(PALETTES)))
draw = ImageDraw.Draw(atlas)

def paint(tile, theme, variant, is_wall):
    rng = Random(theme * 1831 + variant * 97 + is_wall * 573)
    stone, shadow, edge, inlay, accent = PALETTES[theme]
    x0, y0 = tile * 16, theme * 16
    def line(points, color):
        draw.line([(x0+x, y0+y) for x, y in points], fill=color)
    def pixel(x, y, color):
        draw.point((x+x0, y+y0), fill=color)
    draw.rectangle((x0,y0,x0+15,y0+15), fill=stone)
    if is_wall:
        for row in (0, 5, 10, 15):
            line(((0,row), (15,row)), shadow)
            if row != 15:
                line(((0,row+1), (15,row+1)), edge)
                split = (3 + row + variant * 4) % 11 + 2
                line(((split,row+1),(split,row+4)), shadow)
        if variant == 2:
            line(((6,14),(6,7),(8,4),(10,7),(10,14)), shadow)
            line(((7,13),(7,7),(8,6),(9,7),(9,13)), inlay)
    else:
        line(((0,15),(15,15),(15,0)), shadow)
        line(((1,14),(1,1),(14,1)), edge)
        if variant % 4 == 1:
            line(((6,2),(7,5),(5,7),(8,10),(8,14)), shadow)
            line(((8,10),(11,9),(14,11)), shadow)
        if variant % 4 == 2:
            if theme in (3, 4, 7, 9):
                line(((8,3),(12,7),(8,11),(4,7),(8,3)), inlay)
                line(((8,5),(8,9)), accent)
            else:
                line(((2,11),(6,10),(8,12),(12,12),(13,13)), inlay)
        if variant % 4 == 3:
            line(((1,8),(9,8),(11,10),(14,10)), shadow)
            line(((1,9),(8,9)), edge)
    for _ in range(34):
        x = rng.randint(2,13)
        y = rng.randint(2,13)
        pixel(x, y, rng.choice((stone, stone, edge, inlay)))
    for _ in range(7):
        x, y = rng.randint(2,13), rng.randint(2,13)
        pixel(x,y,rng.choice((shadow, inlay)))

for theme in range(len(PALETTES)):
    for i in range(8):
        paint(i, theme, i, False)
    for i in range(3):
        paint(i+8, theme, i, True)
    paint(11, theme, 0, True)

atlas.save(Path(__file__).resolve().parents[1] / 'assets' / 'catacomb-masonry.png')
