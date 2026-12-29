"""Says new lines in the host's voice: say.py MODEL OUT lines.json [seed]

lines.json: {"name": "what to say", …}. Each is said four times (OUT/name-0.wav … -3.wav) so the best can be kept.
MODEL is a folder with Qwen3-TTS-12Hz-1.7B-Base. About a minute for ten short lines on four cores.
"""
import json
import os
import sys

import soundfile as sf
import torch
from qwen_tts import Qwen3TTSModel

model, out, lines, *seed = sys.argv[1:]
torch.set_num_threads(os.cpu_count() or 4)
torch.manual_seed(int(seed[0]) if seed else 1)
m = Qwen3TTSModel.from_pretrained(model, device_map="cpu", dtype=torch.bfloat16)
w, r = sf.read(f"{os.path.dirname(os.path.abspath(__file__))}/host/host.flac", dtype="float32")
# The liveliest stretch of the host's take, and what's said in it: new lines take their energy from here.
host = m.create_voice_clone_prompt(
    ref_audio=(w[int(14.65 * r) : int(27.25 * r)], r),
    ref_text="It's on the green! One shot left for a birdie. Let's go with... a hockey puck! It slides... it slides... "
    "and it's in! BIRDIE!!! Think you can beat three shots on a par four?",
)[0]
os.makedirs(out, exist_ok=True)
for name, text in json.load(open(lines)).items():
    said, r = m.generate_voice_clone(
        text=[text] * 4, language=["English"] * 4, voice_clone_prompt=[host] * 4,
        max_new_tokens=60 + 2 * len(text), temperature=0.95)
    for i, y in enumerate(said):
        sf.write(f"{out}/{name}-{i}.wav", y, r)
    print(name, [round(len(y) / r, 1) for y in said], flush=True)
