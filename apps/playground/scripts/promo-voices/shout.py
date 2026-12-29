"""The birdie, shouted: Kokoro's readings with the tune widened and lifted (WORLD), and a small crowd."""
import sys,json,numpy as np
R=sys.argv[1];sys.path[:0]=[R+'/lib',R+'/lib4',R+'/s'];sys.argv=['x',R,'2']
import pick,onnxruntime as ort,soundfile as sf,pyworld as pw
from kokoro_onnx import Kokoro
names=['am_fenrir','am_puck','am_michael','am_adam','am_eric','af_bella','af_heart','af_nova','af_sarah']
rd=lambda n:np.fromfile(f'{R}/dl/kokoro-js/package/voices/{n}.bin','<f4').reshape(-1,1,256)
o=ort.SessionOptions();o.intra_op_num_threads=2
k=Kokoro.from_session(ort.InferenceSession(R+'/k/model.onnx',o,providers=['CPUExecutionProvider']),R+'/k/v-am_fenrir.npz')
def make(v,ph,sp,row):
    w,r=k.create(ph,voice=np.roll(rd(v),-row,0).copy(),speed=sp,is_phonemes=True,trim=False);q=np.flatnonzero(abs(w)>.004);return w[max(0,q[0]-900):q[-1]+1500],r
def lift(w,r,up,wide,slow):
    x=w.astype('f8');f,t=pw.harvest(x,r,f0_floor=70,f0_ceil=500);sp=pw.cheaptrick(x,f,t,r);ap=pw.d4c(x,f,t,r);v=f>0;m=np.exp(np.log(f[v]).mean())
    g=np.where(v,np.exp(np.log(m)+(np.log(np.maximum(f,1))-np.log(m))*wide)*2**(up/12),0);g=np.minimum(g,520)
    return pw.synthesize(g,sp,ap,r,5*slow).astype('f4')
c=[];n=0
for ph in ('bˈɜːdi!','bˈɜːːdiː!','bˈɜːːdiːː!!'):
    for sp,row in ((.8,5),(.7,30),(.85,60)):
        w,r=make('am_fenrir',ph,sp,row)
        for up,wide,slow in ((0,1,1),(3,1.7,1.1),(5,1.7,1.15)):
            y=w if wide==1 else lift(w,r,up,wide,slow);p=f'{R}/out/p7-0-{100+n}.wav';sf.write(p,y/abs(y).max()*.9,r);s=pick.spread(y,r);c.append((100+n,ph,sp,row,up,round(float(s[0]),1),round(float(s[1]),1),round(len(y)/r,2),pick.hear(p)));n+=1
for x in c:print(*x)
cr=[]
for i,v in enumerate(names[1:]):
    w,r=make(v,'bˈɜːːdiː!',.72+.03*(i%4),20);f=f'crowd{i}.wav';sf.write(f'{R}/out/{f}',w/abs(w).max()*.9,r);cr.append({'file':f,'up':[2,3,1,4,2,1,3,2][i],'tempo':[.9,.95,.85,1,.92,.88,.95,.9][i]})
json.dump(cr,open(R+'/out/crowd.json','w'))
