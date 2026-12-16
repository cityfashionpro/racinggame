# ESA WorldCover 2021 (10 m) resampled to the game's 10 m grid round the chosen place.
# 0 = open land (crops, grass), 85 = trees or shrubs, 170 = water or wetland, 255 = built-up
import json, sys, numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
g = np.array(Image.open(sys.argv[1]))
d = json.load(open(sys.argv[2]))
N = g.shape[0]; C = 10; HALF = 2600
out = np.zeros_like(g)
out[(g == 10) | (g == 20)] = 85
out[(g == 80) | (g == 90)] = 170
out[g == 50] = 255
# no lake on a road, nor in the user's models
rm = Image.new('L', (N, N), 0); dr = ImageDraw.Draw(rm)
S = lambda x, z: ((x + HALF) / C, (z + HALF) / C)
for r in d['r']:
    f = r[6]; dr.line([S(f[i], f[i+1]) for i in range(0, len(f), 2)], fill=255, width=max(1, round((r[0] + 6) / C)))
rm = np.array(rm) > 0
x0, z0, x1, z1 = S(560, -320) + S(690, 390)
rm[int(z0):int(z1)+1, int(x0):int(x1)+1] = True
w = (out == 170) & ~rm
lab, n = ndimage.label(w); sz = ndimage.sum(w, lab, range(1, n + 1))
keep = np.isin(lab, 1 + np.nonzero(sz >= 4)[0])
out[(out == 170) & ~keep] = 0
t = out == 85
lab, n = ndimage.label(t); sz = ndimage.sum(t, lab, range(1, n + 1))
out[t & ~np.isin(lab, 1 + np.nonzero(sz >= 3)[0])] = 0
for v in (0, 85, 170, 255): print(v, round((out == v).mean() * 100, 1))
Image.fromarray(out.astype(np.uint8), 'L').save(sys.argv[3], optimize=True)
