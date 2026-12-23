# Quantise rendered PNGs (palette + dithering) to stay well under Orca's size limits.
import json
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parents[2]
manifest = json.loads((root / 'orca-plugin.json').read_text())
for p in [root / 'media/screenshot-1.png', root / manifest['cover']['path'],
          *(root / shot['path'] for shot in manifest['screenshots'])]:
    im = Image.open(p).convert('RGB')
    if p.stat().st_size > 700_000:
        im.quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(p, optimize=True)
    print(p.name, im.size, p.stat().st_size // 1024, 'KB')
