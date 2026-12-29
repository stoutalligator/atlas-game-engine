import sys,json,re,glob,numpy as np
from difflib import SequenceMatcher
R=sys.argv[1];sys.path.insert(0,R+'/lib')
import soundfile as sf
from faster_whisper import WhisperModel
M=WhisperModel(R+'/dl/wh',device='cpu',compute_type='int8',cpu_threads=int(sys.argv[2]))
L=json.load(open(R+'/s/script.json'))
norm=lambda t:re.sub(r'[^a-z0-9 ]','',t.lower().replace('-',' ').replace('meter','metre').replace('two hundred and four','204').replace('200 and 4','204').replace('200 and four','204').replace('seven','7').replace('nine','9').replace('three','3').replace('four','4').replace('its ','it is ')).split()
def spread(w,r):
    P=[];n=int(r*.046);h=np.hanning(n);E=[]
    for i in range(0,len(w)-n,r//100):
        s=w[i:i+n];e=np.sqrt((s**2).mean());E.append(e);Z=np.abs(np.fft.rfft(s*h,4096));f=np.fft.rfftfreq(4096,1/r);Z[(f<80)|(f>3000)]=0
        a=np.fft.irfft(Z**2);lo,hi=r//450,r//80;k=lo+a[lo:hi].argmax();P.append(12*np.log2(r/k/100) if a[k]>.55*a[0] else np.nan)
    P=np.array(P);E=np.array(E);P[E<E.max()*.1]=np.nan;q=P[~np.isnan(P)]
    return (np.percentile(q,95)-np.percentile(q,5),np.median(q)) if len(q)>5 else (0,0)
def hear(p):
    w,r=sf.read(p,dtype='float32');x=np.interp(np.arange(int(len(w)*16000/r))*r/16000,np.arange(len(w)),w).astype('f4')
    return ' '.join(s.text.strip() for s in M.transcribe(x,language='en',beam_size=3,condition_on_previous_text=False)[0])
if __name__=='__main__':
    for n in sys.argv[3:]:
        if n.startswith('kokoro'):
            w,r=sf.read(f'{R}/out/{n}.wav');print(n,'spread %.1f'%spread(w,r)[0],hear(f'{R}/out/{n}.wav'));continue
        best=[]
        for i,t in enumerate(L):
            c=[]
            for p in sorted(glob.glob(f'{R}/out/cb-{n}-{i}-*.wav')):
                w,r=sf.read(p);h=hear(p);m=SequenceMatcher(None,norm(t),norm(h)).ratio();s=spread(w,r);c.append((m*20+min(s[0],20)*.5,m,round(s[0],1),round(len(w)/r,2),p,h))
            b=max(c);best.append(b[4]);print(n,i,'%.2f'%b[1],b[2],b[3],b[4][-7:],b[5],'| others',[('%.2f'%x[1],x[2],x[3]) for x in c if x is not b],flush=True)
        json.dump(best,open(f'{R}/s/best-{n}.json','w'))
