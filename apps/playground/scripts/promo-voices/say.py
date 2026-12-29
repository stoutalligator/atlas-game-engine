"""Voice D (Kokoro am_fenrir): several readings of each phrase, the clearest lively one kept."""
import sys,json,re,numpy as np
R,part,of=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]);sys.path[:0]=[R+'/lib',R+'/s'];sys.argv=['x',R,'1']
import pick,onnxruntime as ort,soundfile as sf
from difflib import SequenceMatcher
from kokoro_onnx import Kokoro
o=ort.SessionOptions();o.intra_op_num_threads=1
k=Kokoro.from_session(ort.InferenceSession(R+'/k/model.onnx',o,providers=['CPUExecutionProvider']),R+'/k/v-am_fenrir.npz')
V=np.fromfile(f'{R}/dl/kokoro-js/package/voices/am_fenrir.bin','<f4').reshape(-1,1,256)
P=[(i,j,t) for i,l in enumerate(json.load(open(R+'/s/putty.json'))) for j,t in enumerate(l)]
D={tuple(l.split()[:2]) for l in open(R+'/s/done.log')};P=[x for x in P if (str(x[0]),str(x[1])) not in D]
EXC=('!','?')
for i,j,t in P[part::of]:
    say=t.replace('games.study-atlas.com','games dot study dash atlas dot com').replace('BIRDIE','Birdie').replace('...',',' if 'with' in t else '...')
    say=say[0].upper()+say[1:];ph=k.tokenizer.phonemize(say,'en-us');c=[]
    base=1.12 if len(t)>30 else 1.0
    if 'slides' in t or 'BIRDIE' in t:base=.85
    for n,(sp,sh) in enumerate([(1,0),(1,12),(1,30),(1.08,5),(.93,5),(.93,20),(1.08,50),(1,80)]):
        # (Another row of the voice's table is another reading of it.)
        w,r=k.create(ph,voice=np.roll(V,-sh,0).copy(),speed=base*sp,is_phonemes=True,trim=False)
        q=np.flatnonzero(abs(w)>.004);w=w[max(0,q[0]-900):q[-1]+1500]
        p=f'{R}/out/p{i}-{j}-{n}.wav';sf.write(p,w,r);h=pick.hear(p);m=SequenceMatcher(None,pick.norm(say),pick.norm(h.replace('.com',' dot com').replace('games.','games dot ').replace('study-','study dash '))).ratio();s=pick.spread(w,r)
        c.append((m*20+min(s[0],18)*.5,n,round(m,2),float(round(s[0],1)),float(round(s[1],1)),round(len(w)/r,2),h))
    c.sort(reverse=True);print(i,j,json.dumps(c[:3]),flush=True)
