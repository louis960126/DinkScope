"""Offline lab tool. Fail closed on non-court views. No audio or source metadata.
The layout and blue floor profile here are specific to the 2026 AOPC broadcast.
Input and output are not assets of the distributed app.
"""
import argparse, hashlib, json, math, subprocess
from pathlib import Path
import cv2 as cv
import numpy as np
import imageio_ffmpeg as ff

cv.setNumThreads(1)
parser = argparse.ArgumentParser()
parser.add_argument('input',type=Path)
parser.add_argument('output',type=Path)
parser.add_argument('--blank',required=True,help='Comma-separated start-end seconds, including title cards.')
parser.add_argument('--hash',required=True,help='Expected Internet Archive file SHA-1, checked before processing.')
parser.add_argument('--layout',default='aopc',choices=['aopc'])
args=parser.parse_args()
def digest(path,kind='sha256'):
    with path.open('rb') as f: return hashlib.file_digest(f,kind).hexdigest()
if digest(args.input,'sha1') != args.hash: raise ValueError("incomplete or different original")
if args.output.resolve()==args.input.resolve(): raise ValueError("choose a separate output path")
W,H=640,360
black=np.zeros((H,W,3),np.uint8)
blank=[tuple(map(float,pair.split('-'))) for pair in args.blank.split(',')]
# Rectangles in output pixels, half-open. Includes the side screens and all channel bugs.
masks=[(0,0,208,86),(0,0,170,166),(465,0,640,166),(0,0,640,15),(0,166,48,360),(592,166,640,360)]
def court(im):
    # The baseline, net and logo are not used as a score cue. Test distributed court colour and lines.
    sample=im[80:310:5,213:433:5]
    b,g,r=cv.split(sample)
    blue=(b>135)&(cv.subtract(b,r)>68)&(cv.subtract(g,r)>38)
    if blue.mean()<.68: return False
    if min(blue[:16].mean(),blue[16:32].mean(),blue[32:].mean())<.49: return False
    # The overhead scoreboard slate can sit over the entire centre. Require the white back line and service line.
    bottom=im[266:281,147:491:4,2]
    if (bottom.max(axis=0)>164).mean()<.56: return False
    centre=im[165:260:3,309:332,2]
    return (centre.max(axis=1)>154).mean()>.44
def run():
    video=cv.VideoCapture(str(args.input))
    fps=video.get(cv.CAP_PROP_FPS)
    frames=round(video.get(cv.CAP_PROP_FRAME_COUNT))
    if not video.isOpened() or not (20<=fps<=61): raise ValueError("unsupported timing")
    rate=fps/2 if fps>48 else fps
    stream=[ff.get_ffmpeg_exe(),'-nostdin','-hide_banner','-loglevel','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s','640x360','-r',str(rate),'-i','pipe:0','-an','-sn','-dn','-map_metadata','-1','-vcodec','libx264','-threads','3','-preset','veryfast','-crf','16','-pix_fmt','yuv420p','-g',str(round(rate*2)),'-movflags','+faststart',str(args.output)]
    proc=subprocess.Popen(stream,stdin=subprocess.PIPE)
    n=0; active=[]; i=0
    try:
        while video.grab():
            idx=i;i+=1
            if fps!=rate and idx%2: continue
            t=idx/fps; frame=black
            if not any(a<=t<=z for a,z in blank):
                ok,raw=video.retrieve()
                if not ok: raise ValueError('decode error')
                im=cv.resize(raw,(W,H),interpolation=cv.INTER_LINEAR)
                for x,y,u,v in masks: im[y:v,x:u]=0
                if court(im):
                    frame=im
                    if active and active[-1][1]==n: active[-1][1]=n+1
                    else: active.append([n,n+1])
            proc.stdin.write(memoryview(frame))
            n+=1
            if n%6000==0: print(n,round(t,1),'seconds',len(active),'windows',flush=True)
    finally:
        video.release();proc.stdin.close()
    if proc.wait()!=0 or i!=frames: raise ValueError(('duration mismatch',i,frames))
    # Verify the encoded file by reading every decoded sample. H.264 block edges are excluded.
    v=cv.VideoCapture(str(args.output));m=0;peak=0;unmasked=0
    while True:
        ok,img=v.read()
        if not ok:break
        a=img[16:77,25:190]; peak=max(peak,int(a.max()))
        if a.max()>20: unmasked+=1
        m+=1
    if m!=n or unmasked: raise ValueError(('mask verification',n,m,unmasked,peak))
    meta={'sourceSHA256':digest(args.input),'sourceFrames':frames,'sourceFPS':fps,'sha256':digest(args.output),'fps':rate,'frames':n,'blankSeconds':blank,'masks':masks,'verifiedFrames':m,'scoreAreaPeak':peak,'visibleFrames':sum(b-a for a,b in active),'windows':active}
    args.output.with_suffix('.mask.json').write_text(json.dumps(meta,indent=1),encoding='utf-8')
    print({k:v for k,v in meta.items() if k!='windows'},flush=True)
if __name__=='__main__':run()
