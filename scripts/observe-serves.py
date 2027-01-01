"""Camera-specific serve experiment. No access to the scoreboard, audio or truth labels.
Game boundaries and changes of ends were marked by inspecting masked jerseys and breaks.
"""
import hashlib, json, sys
from pathlib import Path
import cv2 as cv
import numpy as np

cv.setNumThreads(1)
root = Path('.work/blind')
key = sys.argv[1]
assert key in ('d', 's')
meta = json.loads((root / (key+'.mask.json')).read_text())
source = root / (key+'.mp4')
with source.open('rb') as f:
    assert hashlib.file_digest(f,'sha256').hexdigest() == meta['sha256']
assert meta['scoreAreaPeak'] == 0 and meta['frames'] == meta['verifiedFrames'] and meta['fps'] == 30

# Seconds, game, team on near end. These are session settings, not model outputs.
rotations = ([(0,1,'A'), (900,2,'B'), (1700,3,'A'), (2400,3,'B')] if key=='s'
             else [(0,1,'A'), (1150,2,'B')])
windows=[]
for a,b in meta['windows']:
    if windows and a-windows[-1][1] < 40:
        windows[-1][1]=b
    else:
        windows.append([a,b])
windows=[[a,b] for a,b in windows if b-a>20]
v=cv.VideoCapture(str(source))
rows=[]
def pixels(img):
    b,g,r=cv.split(img)
    return int(((b<120)&(g<115)&(r<154)).sum())

for i,(a,b) in enumerate(windows):
    _,game,near = [row for row in rotations if row[0]*30<=a][-1]
    samples=[]
    v.set(1,a)
    for j in range(min(21,b-a)):
        assert v.grab()
        if j%3: continue
        ok,im=v.retrieve()
        assert ok
        if im[218:256,260:380,0].mean()<50: continue
        # Singles: near server at centre baseline. Doubles: near returner's
        # partner up at the non-volley line indicates far team serving.
        area=im[165:352,206:434] if key=='s' else im[113:169,180:462]
        samples.append(pixels(area))
    signal=round(float(np.median(samples)))
    isNear=signal>150 if key=='s' else signal<80
    server=near if isNear else ('B' if near=='A' else 'A')
    rows.append(dict(window=i+1,start=round(a/30,3),end=round(b/30,3),
                     game=game,near=near,server=server,signal=signal))
v.release()
(root/(key+'.observed.json')).write_text(json.dumps(dict(rotations=rotations,rows=rows),indent=2))
print(' '.join(str(r['window'])+('N' if r['near']==r['server'] else 'F')+str(r['signal']) for r in rows))
