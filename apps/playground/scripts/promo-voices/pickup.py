import sys,time,torch,soundfile as sf
R=sys.argv[1];torch.set_num_threads(4);from qwen_tts import Qwen3TTSModel
m=Qwen3TTSModel.from_pretrained(R+'/dl/base',device_map='cpu',dtype=torch.bfloat16);w,r=sf.read(R+'/out/mid2-1.wav',dtype='float32')
P=lambda a,b,t:m.create_voice_clone_prompt(ref_audio=(w[int(a*r):int(b*r)],r),ref_text=t)[0]
A=P(0,9.4,"Three shots. That's all it took. This is Putty! It's golf, and you get nine sports to choose from every day. But you can only use each one once!")
B=P(14.65,27.25,"It's on the green! One shot left for a birdie. Let's go with... a hockey puck! It slides... it slides... and it's in! BIRDIE!!! Think you can beat three shots on a par four?")
J=[('bow',A,"Disc first... two hundred and four meters! Now the boh... it's on the green!")]*2+[('bow',B,"Disc first... two hundred and four meters! Now the beau... it's on the green!")]*2+[('go',B,"Let's go with... a hockey puck! It's going... it's going... and in! BIRDIE!!!")]*5+[('end',B,"Think you can beat three shots on a par four? It's a free to play game, at games dot study dash atlas dot com.")]*2+[('end',A,"It's a free to play game, at games dot study dash atlas dot com.")]*2
torch.manual_seed(21);t=time.time();x,r=m.generate_voice_clone(text=[j[2] for j in J],language=['English']*len(J),voice_clone_prompt=[j[1] for j in J],max_new_tokens=190,temperature=0.95)
n={}
for j,y in zip(J,x):
    k=n.get(j[0],0);n[j[0]]=k+1;sf.write(f'{R}/out/{j[0]}-{k}.wav',y,r)
print('made',len(x),round(time.time()-t))
