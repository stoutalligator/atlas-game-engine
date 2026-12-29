"""One line again, in the voice of a take: pickup.py ROOT TAKE FROM TO "what's said there" OUT text|text…"""
import sys,time,torch,soundfile as sf
R,f,a,b,said,out,texts=sys.argv[1:];torch.set_num_threads(4);from qwen_tts import Qwen3TTSModel
m=Qwen3TTSModel.from_pretrained(R+'/dl/base',device_map='cpu',dtype=torch.bfloat16);T=texts.split('|')
w,r=sf.read(f'{R}/out/{f}.wav',dtype='float32');p=m.create_voice_clone_prompt(ref_audio=(w[int(float(a)*r):int(float(b)*r)],r),ref_text=said)[0]
torch.manual_seed(3);t=time.time();x,r=m.generate_voice_clone(text=T,language=['English']*len(T),voice_clone_prompt=[p]*len(T),max_new_tokens=60,temperature=1.0)
for i,y in enumerate(x):sf.write(f'{R}/out/{out}-{i}.wav',y,r)
print('made',len(x),round(time.time()-t))
