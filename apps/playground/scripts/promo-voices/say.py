"""Says new lines in the host's voice: say.py MODEL OUT story.json|lines.json [seed] [takes] [passage,…]

From a story it says each passage of its script (OUT/<story>-<passage>-0.wav …), or only those listed.
lines.json is {"name": "what to say", …}. Each is said a few times (OUT/name-0.wav …, 4 unless told) so the best can be kept.
MODEL is a folder with Qwen3-TTS-12Hz-1.7B-Base. About a minute for ten short lines on four cores.
"""
import json
import os
import re
import sys

import soundfile as sf
import torch
from qwen_tts import Qwen3TTSModel

model, out, lines, *more = sys.argv[1:]
seed, takes = more[:1], int(more[1]) if len(more) > 1 else 4
torch.set_num_threads(os.cpu_count() or 4)
torch.manual_seed(int(seed[0]) if seed else 1)
m = Qwen3TTSModel.from_pretrained(model, device_map="cpu", dtype=torch.bfloat16)
here = f"{os.path.dirname(os.path.abspath(__file__))}/host"
w, r = sf.read(f"{here}/host.flac", dtype="float32")
# The liveliest stretch of the host's take, and what's said in it: new lines take their energy from here.
host = m.create_voice_clone_prompt(
    ref_audio=(w[int(14.65 * r) : int(27.25 * r)], r),
    ref_text="It's on the green! One shot left for a birdie. Let's go with... a hockey puck! It slides... it slides... "
    "and it's in! BIRDIE!!! Think you can beat three shots on a par four?",
)[0]
# The same host having a bad day, for the passages a story lists as "tired".
w, r = sf.read(f"{here}/tired.flac", dtype="float32")
tired = m.create_voice_clone_prompt(
    ref_audio=(w, r),
    ref_text="Ugh. Yeah... So, this was my worst hole ever. I don't even want to talk about it. I hit a rock. "
    "Then I hit another rock. I'm just... I'm so tired.",
)[0]
os.makedirs(out, exist_ok=True)
story = json.load(open(lines))
low = {f"{os.path.basename(lines).removesuffix('.json')}-{k}" for k in story.get("tired", [])}
if "script" in story:
    base = os.path.basename(lines).removesuffix(".json")
    story = {f"{base}-{k}": " ".join(v) for k, v in story["script"].items() if len(more) < 3 or k in more[2].split(",")}
for name, text in story.items():
    # Words he'd otherwise get wrong, and three marks for a shout.
    text = re.sub(r"games\.study-atlas\.com", "games dot study atlas dot com", text)
    text = re.sub(r"\bbow\b", "boh", text).replace("Bow", "Boh")
    text = re.sub(r"\*(.*)!$", r"\1!!!", text)
    if "-shout" in name:
        text = re.sub(r"!$", "!!!", text)
    said, r = m.generate_voice_clone(
        text=[text] * takes, language=["English"] * takes, voice_clone_prompt=[tired if name in low else host] * takes,
        max_new_tokens=60 + 2 * len(text), temperature=0.95)
    for i, y in enumerate(said):
        sf.write(f"{out}/{name}-{i}.wav", y, r)
    print(name, [round(len(y) / r, 1) for y in said], flush=True)
