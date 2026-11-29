"""Build a self-contained Dark Tavern HTML, compatible with file://."""
import base64
import re
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
output = Path(sys.argv[1]) if len(sys.argv) > 1 else root / 'dist' / 'Dark-Tavern-Offline.html'
page = (root / 'index.html').read_text()

def image_url(path, mime):
    data = base64.b64encode((root / path).read_bytes()).decode('ascii')
    return f'data:image/{mime};base64,{data}'

def stylesheet(match):
    return '<style>\n' + (root / match[1]).read_text() + '\n</style>'

def javascript(match):
    code = (root / match[1]).read_text()
    code = code.replace("'assets/iron-and-ember.webp'", repr(image_url('assets/iron-and-ember.webp','webp')))
    code = code.replace("'assets/catacomb-masonry.png'", repr(image_url('assets/catacomb-masonry.png','png')))
    code = code.replace("'assets/vault-props.png'", repr(image_url('assets/vault-props.png','png')))
    if "'assets/icons/'+n+'.png'" in code:
        icons = {name:image_url(f'assets/icons/{name}.png','png') for name in ['skull','heart','mana','bubble']}
        code = code.replace("'assets/icons/'+n+'.png'", '(' + repr(icons) + ')[n]')
    if "'assets/boss/' + kind + '.png'" in code:
        icons = {name:image_url(f'assets/boss/{name}.png','png') for name in ['inferno','frost','summon']}
        code = code.replace("'assets/boss/' + kind + '.png'", '(' + repr(icons) + ')[kind]')
    if "'assets/endless/'+def.file" in code:
        assets = {path.name:image_url('assets/endless/'+path.name, 'webp' if path.suffix == '.webp' else 'png')
                  for path in sorted((root / 'assets' / 'endless').iterdir())}
        code = code.replace("'assets/endless/'+def.file", '(' + repr(assets) + ')[def.file]')
    if re.search('</script', code, re.IGNORECASE):
        raise ValueError(f'Cannot safely inline script {match[1]}')
    return '<script>\n' + code + '\n</script>'

page = re.sub(r'<link rel="stylesheet" href="(src/[^"]+\.css)">', stylesheet, page)
page = re.sub(r'<script src="(src/[^"]+\.js)"></script>', javascript, page)
output.parent.mkdir(parents=True, exist_ok=True)
output.write_text(page)
print(output)
