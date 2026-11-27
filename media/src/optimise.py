# Quantise rendered PNGs (palette + dithering) to stay well under Orca's size limits.
import sys, os
from PIL import Image
d = os.path.join(os.path.dirname(__file__), '..')
for n in ['cover','screenshot-1','screenshot-2','screenshot-3','screenshot-4','screenshot-5']:
    p = os.path.join(d, n + '.png'); im = Image.open(p).convert('RGB')
    if os.path.getsize(p) > 700_000:
        im.quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(p, optimize=True)
    print(n, im.size, os.path.getsize(p)//1024, 'KB')
