import rasterio, numpy as np, json, sys
from rasterio.windows import from_bounds
from PIL import Image
CLAT, CLON, HALF = 23.127664, 90.337887, 2600
import math
R_LAT = 110574; R_LON = 111320*math.cos(math.radians(CLAT))
d = rasterio.open(sys.argv[1])
la0, la1 = CLAT-HALF/R_LAT-0.002, CLAT+HALF/R_LAT+0.002
lo0, lo1 = CLON-HALF/R_LON-0.002, CLON+HALF/R_LON+0.002
w = from_bounds(lo0, la0, lo1, la1, d.transform)
a = d.read(1, window=w, boundless=True)
t = d.window_transform(w)
C = 10; N = 2*HALF//C
xs = (np.arange(N)+0.5)*C - HALF
lon = CLON + xs/R_LON; lat = CLAT - xs/R_LAT  # rows: z south
col = ((lon - t.c)/t.a).astype(int); row = ((lat - t.f)/t.e).astype(int)
g = a[np.clip(row,0,a.shape[0]-1)][:, np.clip(col,0,a.shape[1]-1)]
vals, cnt = np.unique(g, return_counts=True)
print({int(v): round(c/g.size*100,1) for v,c in zip(vals,cnt)})
Image.fromarray(g.astype(np.uint8)).save(sys.argv[2])
pal = {10:(0,100,0),20:(255,187,34),30:(255,255,76),40:(240,150,255),50:(250,0,0),60:(180,180,180),80:(0,100,200),90:(0,150,160),95:(0,207,117),100:(250,230,160)}
rgb = np.zeros(g.shape+(3,),np.uint8)
for k,v in pal.items(): rgb[g==k]=v
Image.fromarray(rgb).save(sys.argv[3])
