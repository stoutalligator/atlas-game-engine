import sys,json,time,re,numpy as np
R=sys.argv[1];sys.path.insert(0,R+'/lib')
import onnxruntime as ort,soundfile as sf
from tokenizers import Tokenizer
ref,name,ex,temp=sys.argv[2],sys.argv[3],float(sys.argv[4]),float(sys.argv[5]);lines=[int(x) for x in sys.argv[6].split(',')];seeds=[int(x) for x in sys.argv[7].split(',')];th=int(sys.argv[8])
o=ort.SessionOptions();o.intra_op_num_threads=th
N=lambda n:ort.InferenceSession(f'{R}/dl/cb/onnx/{n}.onnx',o,providers=['CPUExecutionProvider'])
emb,lm=N('embed_tokens'),N('language_model_q4')
a,r=sf.read(ref,dtype='float32')
if a.ndim>1:a=a.mean(1)
if r!=24000:a=np.interp(np.arange(int(len(a)*24000/r))*r/24000,np.arange(len(a)),a).astype('f4')
a=a[:int(24000*5.6)]
enc=N('speech_encoder');cond,ptok,xv,pf=enc.run(None,{'audio_values':a[None]});del enc
dec=N('conditional_decoder');tk=Tokenizer.from_file(R+'/dl/cb/tokenizer.json')
L=json.load(open(R+'/s/script.json'));names=[i.name for i in lm.get_inputs() if i.name.startswith('past')]
def say(t,seed):
    g=np.random.default_rng(seed);ids=np.array([tk.encode(t).ids],'i8')
    pos=np.where(ids>=6561,0,np.arange(ids.shape[1])[None]-1);E=np.array([ex],'f4')
    x=np.concatenate([cond,emb.run(None,{'input_ids':ids,'position_ids':pos,'exaggeration':E})[0]],1)
    past={n:np.zeros((1,16,0,64),'f4') for n in names};out=[6561];n=x.shape[1]
    for i in range(int(60+len(t)*3.2)):
        lo,*pr=lm.run(None,{'inputs_embeds':x,'attention_mask':np.ones((1,n),'i8'),**past});lo=lo[0,-1].astype('f8')
        u=np.unique(out);lo[u]=np.where(lo[u]<0,lo[u]*1.2,lo[u]/1.2)
        p=np.exp((lo-lo.max())/temp);p/=p.sum();p[p<.05*p.max()]=0;p/=p.sum();k=int(g.choice(len(p),p=p))
        if k==6562:break
        out.append(k);past=dict(zip(names,pr));n+=1
        x=emb.run(None,{'input_ids':np.array([[k]],'i8'),'position_ids':np.array([[i+1]],'i8'),'exaggeration':E})[0]
    st=np.concatenate([ptok,np.array([out[1:]],'i8')],1)
    return dec.run(None,{'speech_tokens':st,'speaker_embeddings':xv,'speaker_features':pf})[0].squeeze()
for i in lines:
    for s in seeds:
        t0=time.time();w=say(L[i],s);sf.write(f'{R}/out/cb-{name}-{i}-{s}.wav',w,24000);print(name,i,s,round(len(w)/24000,2),'s in',round(time.time()-t0,1),flush=True)
