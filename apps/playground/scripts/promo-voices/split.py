"""Splits one take of the whole script at its own pauses, for promo-build.py.

split.py take.wav splits.json OUT shout.wav FROM TO
splits.json: {"0-0": [from, to, "words"], …} in seconds; each phrase keeps the pause that came before it.
"""
import json
import os
import sys

import numpy as np
import soundfile as sf

take, splits, out, shout, a, b = sys.argv[1:]
w, r = sf.read(take)
splits = json.load(open(splits))
os.makedirs(out, exist_ok=True)
picks, before = {}, 0
speech = np.abs(w) > 0.012
for k, (s, e, text) in splits.items():
    i, j = int(s * r), int(e * r)
    loud = np.flatnonzero(speech[i:j]) + i
    first, last = max(i, loud[0] - int(0.03 * r)), min(j, loud[-1] + int(0.06 * r))
    y = w[first:last].copy()
    n = int(0.008 * r)
    y[:n] *= np.linspace(0, 1, n)
    y[-n:] *= np.linspace(1, 0, n)
    sf.write(f"{out}/p{k}-1.wav", y, r)
    # (A take's own long breath between lines is shortened a little.)
    picks[k] = {"take": 1, "text": text, "whole": True, "gap": round(min(0.42, max(0.03, (first - before) / r)), 3)}
    before = last
y, r2 = sf.read(shout)
y = y[int(float(a) * r2) : int(float(b) * r2)]
sf.write(f"{out}/p7-0-1.wav", y, r2)
picks["7-0"] = {"take": 1, "text": "BIRDIE!", "crowd": True}
json.dump(picks, open(f"{out}/picks.json", "w"), indent=1)
