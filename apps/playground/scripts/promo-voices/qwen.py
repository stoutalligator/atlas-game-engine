import sys,time,json,torch,soundfile as sf
R=sys.argv[1];name=sys.argv[2];seeds=[int(x) for x in sys.argv[3].split(',')];torch.set_num_threads(int(sys.argv[4]))
from qwen_tts import Qwen3TTSModel
m=Qwen3TTSModel.from_pretrained(R+'/dl/design',device_map='cpu',dtype=torch.bfloat16 if len(sys.argv)>5 else torch.float32)
V=json.load(open(R+'/voices.json'));T=json.load(open(R+'/text.json'))
for s in seeds:
    torch.manual_seed(s);t=time.time();w,r=m.generate_voice_design(text=T,language='English',instruct=V[name],max_new_tokens=700)
    sf.write(f'{R}/out/{name}-{s}.wav',w[0],r);print(name,s,round(len(w[0])/r,1),'s in',round(time.time()-t),flush=True)
