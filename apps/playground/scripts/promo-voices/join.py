import sys,json,numpy as np
R=sys.argv[1];sys.path.insert(0,R+'/lib')
import soundfile as sf
for n,o in (('def','A-chatterbox-lead'),('fen','B-chatterbox-low'),('bel','C-chatterbox-high')):
    out=[]
    for i,p in enumerate(json.load(open(f'{R}/s/best-{n}.json'))):
        if n=='fen' and i==6:p=p.replace('-1.wav','-2.wav')
        w,r=sf.read(p);k=np.flatnonzero(abs(w)>.01);w=w[max(0,k[0]-1000):k[-1]+2000];w=w/abs(w).max()*(.95 if i==7 else .8)
        out+=[w,np.zeros(int(r*(.35 if i==6 else .16)))]
    sf.write(f'{R}/out/{o}.wav',np.concatenate(out),r)
