"""Builds a cut around a script spoken phrase by phrase.

python3 promo-build.py <voice dir> <picks.json> <out dir> [beat seconds]
The voice dir has one 16-bit mono WAV a phrase (p<line>-<phrase>-<take>.wav); picks.json says which take of
each, and its words. Writes cut.json (for promo-edit.cjs) and voice.wav. With a beat length, the big moments
(the first shot, each stroke, the birdie, the end card) are moved on to the beat, counted from the birdie.
"""
import json
import subprocess
import sys

import numpy as np

vdir, picks, out, *more = sys.argv[1:]
beat = float(more[0]) if more else 0
# (The arcade look goes with the beat.)
look = "arcade" if beat else "clean"
SR = 44100
picks = json.load(open(picks))
said = {}
for key, p in picks.items():
    # Pitch and pace can be moved a little: a phrase's lift.
    f = f"rubberband=pitch={2 ** (p.get('up', 0) / 12):.4f}:tempo={p.get('tempo', 1)}:formant=preserved:pitchq=quality,loudnorm=I=-17:TP=-2"
    raw = subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-i", f"{vdir}/p{key}-{p['take']}.wav", "-af", f, "-ar", str(SR), "-ac", "1", "-f", "f32le", "-"],
        check=True, capture_output=True).stdout
    a = np.frombuffer(raw, "<f4")
    loud = np.flatnonzero(np.abs(a) > 0.008)
    said[key] = a[max(0, loud[0] - 1200) : loud[-1] + 2600]
dur = {k: len(a) / SR for k, a in said.items()}
at = {}


def say(key, t):
    at[key] = t
    return t + dur[key]


def on(t):
    """The next beat at or after t."""
    return t if not beat else np.ceil(t / beat - 0.05) * beat


# When everything happens, from what's said.
t = say("0-0", 0.1)
t = say("0-1", t + 0.08)
hook_end = on(t + 0.05)
t = say("1-0", hook_end + 0.08)
title_end = t
t = say("1-1", t + 0.12)
t = say("2-0", t + 0.12)
one = on(t + 0.12)
t = say("3-0", one + 0.08)
t = say("3-1", t + 0.1)
land = max(t + 0.15, one + 2.2)
t = say("3-2", land + 0.1)
two = on(max(t, land + 1.7) + 0.05)
t = say("4-0", two + 0.06)
green = on(max(t + 0.1, two + 1.5))
t = say("4-1", green + 1.0)
hold = on(t + 0.1)
t = say("5-0", hold + 0.05)
spin = t
t = say("5-1", t + 0.05)
reveal = on(t + 0.35)
t = say("5-2", reveal)
roll = on(t + 0.1)
t = say("6-0", roll + 0.5)
cup = max(t + 0.15, roll + 1.9)
t = say("6-1", cup + 0.05)
win = on(max(t + 0.3 + dur["6-2"] + 0.22, cup + 2.7))
say("6-2", win - 0.22 - dur["6-2"])
say("7-0", win + 0.03)
recap = on(win + max(dur["7-0"] + 0.25, 1.75))
t = say("8-0", recap + 0.1)
last = on(max(t + 0.1, recap + (2.4 if look == "clean" else 2.9)))
t = say("9-0", last + 0.12)
t = say("9-1", t + 0.12)
length = t + 1.0

S = []


def scene(a, b, clip, el, to_el, kind, shot=None, **kw):
    s = {"at": round(a, 3), "to": round(b, 3), "clip": clip, "el": el, "rate": round((to_el - el) / (b - a), 4), "kind": kind, **kw}
    if shot is not None:
        s["shot"] = shot
    S.append(s)


third = hook_end / 3
scene(0, third, "s1-chase", 0.12, 1.5, "hook", 0)
scene(third, 2 * third, "s2-side", 0.5, 1.4, "hook", 1)
scene(2 * third, hook_end, "s3-green", 3.2, 4.0, "hook", 2)
scene(hook_end, one, "fly", 0, 1, "bag", deal=round(at["1-1"] + 0.9 - hook_end, 3), title=round(title_end - hook_end + 0.3, 3), used=round(at["2-0"] + dur["2-0"] * 0.72 - hook_end, 3))
scene(one, land, "s1-chase", 0, 4.4, "shot", 0)
scene(land, two, "s1-end", 10, 13.2, "shot", 0)
scene(two, green, "s2-chase", 0, 3.0, "shot", 1)
scene(green, hold, "s2-green", 1.9, 1.9 + (hold - green) * 1.35, "shot", 1)
scene(hold, roll, "s3-chase", 0, 0, "pick", spin=round(spin - hold, 3), reveal=round(reveal - hold, 3))
scene(roll, cup, "s3-chase", 0, 2.25, "shot", 2)
scene(cup, win, "s3-green", 2.15, 5, "shot", 2)
scene(win, recap, "s3-green", 5, 5, "win")
if look == "arcade":
    scene(recap, last, "recap", 0, last - recap, "chart")
else:
    scene(recap, last, "s3-green", 5, 5, "map")
scene(last, length, "fly", 0.1, 0.35, "end")

n = int(length * SR)
v = np.zeros(n)
for k, a in said.items():
    if k == "7-0":
        continue
    i = int(at[k] * SR)
    v[i : i + len(a)] += a[: n - i]
# The shout: the voice, with a small crowd of the same words a hair apart behind it, and a little room.
i = int(at["7-0"] * SR)
main = said["7-0"] * 1.5
v[i : i + len(main)] += main
rng = np.random.default_rng(4)
for k, a in enumerate(json.load(open(f"{vdir}/crowd.json")) if picks["7-0"].get("crowd") else []):
    raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", f"{vdir}/{a['file']}", "-af",
        f"rubberband=pitch={2 ** (a['up'] / 12):.4f}:tempo={a['tempo']},highpass=f=220,lowpass=f=5200,loudnorm=I=-20:TP=-3",
        "-ar", str(SR), "-ac", "1", "-f", "f32le", "-"], check=True, capture_output=True).stdout
    c = np.frombuffer(raw, "<f4")
    c = c[np.flatnonzero(np.abs(c) > 0.01)[0] :]
    j = i + int((0.02 + 0.05 * rng.random()) * SR)
    v[j : j + len(c)] += c * 0.42
for d, g in ((0.09, 0.22), (0.17, 0.13), (0.28, 0.07)):
    j = i + int(d * SR)
    v[j : j + len(main)] += main * g
v = np.tanh(v * 1.1) * 0.9
import wave

with wave.open(f"{out}/voice.wav", "wb") as w:
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((v * 32767).astype("<i2").tobytes())

lines = []
for k in sorted(at, key=at.get):
    if k != "7-0":
        lines.append({"at": round(at[k], 3), "to": round(at[k] + dur[k], 3), "text": picks[k]["text"]})
cut = {
    "look": look, "beat": beat,
    "length": round(length, 3), "quiet": [round(roll, 3), round(win, 3)], "tag": "YESTERDAY'S BEST · SAMPLE",
    "names": {"frisbee": "Disc", "bow": "Bow", "puck": "Hockey puck"}, "named": 0.05, "clubs": [], "voice": lines, "scenes": S,
}
json.dump(cut, open(f"{out}/cut.json", "w"), indent=2)
print(length, roll, win)
