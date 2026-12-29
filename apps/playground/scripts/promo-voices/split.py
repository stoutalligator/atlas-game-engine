"""Splits one take of the whole script at its own pauses, for promo-build.py.

split.py TAKES splits.json OUT
splits.json: {"0-0": ["take", from, to, "words"], …} in seconds. Each phrase keeps the pause that came before it; one
said again in another take gives its own pause last. "7-0" is the shout, cut exactly.
"""
import json
import os
import sys

import numpy as np
import soundfile as sf

takes, splits, out = sys.argv[1:]
splits = json.load(open(splits))
os.makedirs(out, exist_ok=True)


def level(w, r):
    """How loud someone is while they're speaking."""
    n = int(0.05 * r)
    e = np.sqrt(np.mean(w[: len(w) // n * n].reshape(-1, n) ** 2, 1))
    return np.sqrt(np.mean(e[e > e.max() * 0.15] ** 2))


sounds, picks, before, main = {}, {}, 0, None
for k, (name, s, e, text, *own) in splits.items():
    if name not in sounds:
        w, r = sf.read(f"{takes}/{name}.flac")
        main = main or level(w, r)
        sounds[name] = (w * main / level(w, r), r)
    w, r = sounds[name]
    i, j = int(s * r), int(e * r)
    if k == "7-0":
        sf.write(f"{out}/p{k}-1.wav", w[i:j], r)
        picks[k] = {"take": 1, "text": text, "crowd": True}
        continue
    loud = np.flatnonzero(np.abs(w[i:j]) > 0.012) + i
    first, last = max(i, loud[0] - int(0.03 * r)), min(j, loud[-1] + int(0.06 * r))
    y = w[first:last].copy()
    n = int(0.008 * r)
    y[:n] *= np.linspace(0, 1, n)
    y[-n:] *= np.linspace(1, 0, n)
    sf.write(f"{out}/p{k}-1.wav", y, r)
    # (A take's own long breath between lines is shortened a little.)
    gap = own[0] if own else min(0.42, max(0.03, first / r - before))
    picks[k] = {"take": 1, "text": text, "whole": True, "gap": round(gap, 3)}
    before = last / r
json.dump(picks, open(f"{out}/picks.json", "w"), indent=1)
