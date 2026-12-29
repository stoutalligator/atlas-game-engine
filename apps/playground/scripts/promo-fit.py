"""Fits the cut to a voice: python3 promo-fit.py cut.json out-cut.json voice.wav line0.wav line1.wav …

One recording a line of the script (16-bit mono WAV, silence trimmed), in order. Each line's scenes
are stretched or squeezed to it, playing the same footage, and the lines are joined into one voice track.
"""
import json
import sys
import wave
from pathlib import Path

import numpy as np

src, dst, track, *files = sys.argv[1:]
# When each sentence of a line starts, if the voice step wrote it down (beside the first recording).
notes = Path(files[0]).parent / "parts.json"
parts = json.loads(notes.read_text()) if notes.exists() else None
cut = json.load(open(src))
LEAD, TAIL = 0.12, 0.28
# The last shot needs its time to roll in, whatever is said over it.
SHOT = 6.0

lines, rate = [], None
for f in files:
    with wave.open(f) as w:
        assert w.getnchannels() == 1 and w.getsampwidth() == 2, f"{f}: 16-bit mono, please"
        assert rate in (None, w.getframerate()), "one sample rate for all"
        rate = w.getframerate()
        lines.append(np.frombuffer(w.readframes(w.getnframes()), "<i2"))
voice, scenes = cut["voice"], cut["scenes"]
assert len(lines) == len(voice), f"{len(voice)} lines wanted"

# Each line owns the scenes that start from just before it to just before the next.
edges = [0.0]
for v in voice[1:]:
    edges.append(max(s["at"] for s in scenes if s["at"] <= v["at"]))
edges.append(cut["length"])
old_quiet = cut["quiet"][1]
new, starts = [0.0], []
for i, a in enumerate(lines):
    need = LEAD + len(a) / rate + TAIL
    if edges[i] < old_quiet <= edges[i + 1]:
        need = max(need, SHOT)
    if i == len(lines) - 1:
        need += 0.9
    starts.append(new[-1] + LEAD)
    new.append(new[-1] + need)


def moved(t):
    i = min(len(lines) - 1, max(0, int(np.searchsorted(edges, t, "right")) - 1))
    return new[i] + (t - edges[i]) * (new[i + 1] - new[i]) / (edges[i + 1] - edges[i])


for s in scenes:
    a, b = moved(s["at"]), moved(s["to"] - 1e-6)
    s["rate"] = round(s["rate"] * (s["to"] - s["at"]) / (b - a), 4)
    s["at"], s["to"] = round(a, 3), round(b, 3)
cut["quiet"] = [round(moved(t), 3) for t in cut["quiet"]]
cut["length"] = round(new[-1], 3)
out = np.zeros(int(new[-1] * rate), "<i2")
for v, a, at in zip(voice, lines, starts):
    v["at"], v["to"] = round(at, 3), round(at + len(a) / rate, 3)
    k = int(at * rate)
    out[k : k + len(a)] = a
if parts:
    for v, p in zip(voice, parts):
        v["parts"] = [{**m, "at": round(v["at"] + m["at"], 3), "to": round(v["at"] + m["to"], 3)} for m in p]


def said(word):
    """When a word of the opening line is said, by the length of the words before it."""
    for p in voice[0].get("parts", [voice[0]]):
        words = p["text"].split(" ")
        cost = [len(w) + 2 + (5 if w[-1] in ".?!" else 2 if w[-1] == "," else 0) for w in words]
        for k, w in enumerate(words):
            if w.strip(".,?!").lower() == word:
                return p["at"] + (p["to"] - p["at"]) * sum(cost[:k]) / sum(cost)
    raise SystemExit(f"the opening never says {word}")


# The opening cuts to each club as it's named.
hooks = [s for s in scenes if s["kind"] == "hook"]
times = [round(said(w), 3) for w in cut["clubs"]]
cut["named"] = times[0]
for a, b, t in zip(hooks, hooks[1:], times[1:]):
    a["to"] = b["at"] = round(t - 0.08, 3)
hooks[1]["rate"] = round(min(1.4, 1.35 / (hooks[1]["to"] - hooks[1]["at"])), 4)
json.dump(cut, open(dst, "w"), indent=2)
with wave.open(track, "wb") as w:
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(rate)
    w.writeframes(out.tobytes())
print("length", cut["length"], "quiet", *cut["quiet"])
