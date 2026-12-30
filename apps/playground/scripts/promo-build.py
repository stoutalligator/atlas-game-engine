"""Times a story from what's said in it: promo-build.py <story.json> <voice dir> <out dir>

Every scene of the story lasts as long as its lines (or its `min`), and its footage plays at whatever speed fills that.
Writes cut.json (for promo-film.cjs and promo-edit.cjs) and voice.wav, and prints when the video ends, when the music
holds back and when it lands. See docs/promo-videos.md for what a story file holds.
"""
import json
import os
import re
import sys
import wave

import numpy as np
import soundfile as sf

story_file, vdir, out = sys.argv[1:4]
story = json.load(open(story_file))
SR = 44100
NAMES = {
    "driver": "Driver", "wedge": "Golf wedge", "softball": "Softball", "aeroring": "Disc", "frisbee": "Disc", "flyer": "Disc",
    "football": "Football", "vortex": "Football", "fieldgoal": "Field goal kick", "soccer": "Soccer ball", "bow": "Bow",
    "javelin": "Javelin", "cornhole": "Cornhole bag", "croquet": "Croquet", "lacrosse": "Lacrosse ball",
    "boomerang": "Boomerang", "puck": "Hockey puck", "plane": "Paper airplane", "baseball": "Baseball",
    "tennis": "Tennis ball", "volleyball": "Volleyball",
}
sounds = {}


def level(w, r):
    """How loud someone is while they're speaking."""
    n = int(0.05 * r)
    e = np.sqrt(np.mean(w[: len(w) // n * n].reshape(-1, n) ** 2, 1))
    return np.sqrt(np.mean(e[e > e.max() * 0.15] ** 2))


def sound(name):
    """A take at our rate, as loud as the others."""
    if name not in sounds:
        w, r = sf.read(f"{vdir}/{name}.flac")
        w = w if w.ndim == 1 else w.mean(1)
        w = w * 0.15 / level(w, r)
        # (Through its spectrum, so nothing above the old rate is made up.)
        n = int(len(w) * SR / r)
        spec = np.fft.rfft(w)
        full = np.zeros(n // 2 + 1, complex)
        k = min(len(spec), len(full))
        full[:k] = spec[:k]
        sounds[name] = np.fft.irfft(full, n) * n / len(w)
    return sounds[name]


def speed(y, up):
    """Higher and quicker (or lower and slower), for a voice in the crowd."""
    f = 2 ** (up / 12)
    return np.interp(np.arange(int(len(y) / f)) * f, np.arange(len(y)), y)


phrases, before = [], (None, 0)
for p in json.load(open(f"{vdir}/phrases.json")):
    w = sound(p["file"])
    i, j = int(p["from"] * SR), min(len(w), int(p["to"] * SR))
    loud = np.flatnonzero(np.abs(w[i:j]) > 0.012) + i
    first, last = max(i, loud[0] - int(0.03 * SR)), min(j, loud[-1] + int(0.06 * SR))
    y = w[first:last].copy()
    n = int(0.008 * SR)
    y[:n] *= np.linspace(0, 1, n)
    y[-n:] *= np.linspace(1, 0, n)
    # The speaker's own pause before it (a long breath is shortened a little).
    own = first / SR - before[1] if before[0] == p["file"] else 0.2
    phrases.append({**p, "y": y, "dur": len(y) / SR, "gap": p.get("gap", min(0.42, max(0.03, own)))})
    before = (p["file"], last / SR)

def when(shot, x):
    """A moment of a shot: seconds, or when it hits something ("trunk", "splash-.4"), or its "end"."""
    if x == "on" or not isinstance(x, str):
        return x
    name, sign, more = re.match(r"([a-z]+)([+-]?)([\d.]*)$", x).groups()
    s = story["shots"][shot]
    return max(0, (s["sec"] if name == "end" else s["events"][name]) + (float(more) if more else 0) * (-1 if sign == "-" else 1))


scenes, voice, t, n, quiet, drop, flop = [], [], 0.0, 0, None, None, None
for s in story["scenes"]:
    says = phrases[n : n + s.get("says", 0)]
    n += len(says)
    start = t
    t += s.get("lead", 0)
    starts = []
    for k, p in enumerate(says):
        t += 0.05 if not start and not k else 0.03 if p.get("shout") else 0 if s.get("lead") and not k else p["gap"]
        if s.get("late") is not None and k == len(says) - 1:
            # Held back so it lands with the picture.
            t = max(t, start + s["min"] - s["late"] - p["dur"])
        starts.append(round(t, 3))
        voice.append({"at": round(t, 3), "to": round(t + p["dur"], 3), "text": p["text"], "p": p})
        t += p["dur"]
    t = max(t + s.get("tail", 0.04), start + s.get("min", 0))
    if s.get("quiet"):
        quiet = start
    if s.get("drop"):
        drop = start
    if s.get("over", {}).get("kind") == "flop":
        flop = start
    # A scene is one piece of footage, or a few that share it.
    cuts = s.get("cuts") or [[s["shot"], s.get("angle", "chase"), *(s["el"] if isinstance(s["el"], list) else [s["el"]] * 2 if s["el"] != "on" else [None, None])]]
    each = (t - start) / len(cuts)
    over = {"kind": "none", **s.get("over", {})}
    for i, (shot, angle, a, b) in enumerate(cuts):
        at = start + i * each
        # Moments can hang on a line ("@1": when the scene's second line starts, "@1+": ends, "@1+-.3": a bit before that).
        o = dict(over)
        for k, v in over.items():
            m = re.match(r"@(\d)(\+?)(-?[\d.]*)$", v) if isinstance(v, str) else None
            if m:
                j = int(m[1])
                o[k] = round(starts[j] - at + (says[j]["dur"] if m[2] else 0) + float(m[3] or 0), 3)
        row = {"at": round(at, 3), "to": round(at + each, 3), "shot": shot, "angle": angle, "el": [a, b], "over": o, "says": starts}
        if "hud" in s:
            row["hud"] = s["hud"]
        scenes.append(row)
# A camera that carries on through a few scenes keeps one speed throughout ("el": "on").
i = 0
while i < len(scenes):
    j = i + 1
    while j < len(scenes) and scenes[j]["el"][0] is None:
        j += 1
    a, b = (when(scenes[i]["shot"], x) for x in scenes[i]["el"])
    if a == "on":
        # Starts where the last one ended, but has its own end.
        a = scenes[i - 1]["el"] + scenes[i - 1]["rate"] * (scenes[i - 1]["to"] - scenes[i - 1]["at"])
    rate = (b - a) / (scenes[j - 1]["to"] - scenes[i]["at"])
    for s in scenes[i:j]:
        s["el"], s["rate"] = round(a + (s["at"] - scenes[i]["at"]) * rate, 5), round(rate, 6)
    i = j
# When a shot hits something, in the scene's own time ("E:trunk").
for s in scenes:
    x = s["over"].get("stampAt")
    if isinstance(x, str):
        s["over"]["stampAt"] = round((when(s["shot"], x.split(":")[-1]) - s["el"]) / s["rate"], 3)
        if not 0 <= s["over"]["stampAt"] < s["to"] - s["at"]:
            sys.exit(f"{s['shot']}: {x} isn't in its scene at {s['at']}")
if n != len(phrases):
    sys.exit(f"{story_file}: the scenes say {n} lines, the voice has {len(phrases)}")
length = t

v = np.zeros(int((length + 1) * SR))


def put(y, at, k=1.0):
    i = int(at * SR)
    v[i : i + len(y)] += y[: len(v) - i] * k


rng = np.random.default_rng(4)
host = f"{os.path.dirname(os.path.abspath(__file__))}/promo-voices/host"
for line in voice:
    p = line.pop("p")
    if not p.get("shout"):
        put(p["y"], line["at"])
        continue
    # The shout: the voice, a small crowd saying it a hair apart behind, and a little room.
    main = p["y"] * 1.4
    put(main, line["at"])
    crowd = []
    if "crowd" not in p:
        for a in json.load(open(f"{host}/crowd.json")):
            w, r = sf.read(f"{host}/{a['file']}")
            y = np.interp(np.arange(int(len(w) * SR / r)) * r / SR, np.arange(len(w)), w)
            crowd.append(speed(y, a["up"]))
    for a in p.get("crowd", []):
        w = sound(a["file"])
        w = w[int(a["share"] * len(w)) :]
        crowd += [speed(w, up) for up in (-3.5, -1.2, 1.6, 3.8)]
    for y in crowd:
        y = y[np.flatnonzero(np.abs(y) > 0.02)[0] :]
        put(y * 0.1 / level(y, SR), line["at"] + 0.02 + 0.05 * rng.random(), 0.42)
    for d, g in ((0.09, 0.22), (0.17, 0.13), (0.28, 0.07)):
        put(main, line["at"] + d, g)
voice = [x for x, p in zip(voice, phrases) if not p.get("shout")]
v = np.tanh(v[: int(length * SR)] * 1.1) * 0.9
os.makedirs(out, exist_ok=True)
with wave.open(f"{out}/voice.wav", "wb") as w:
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((v * 32767).astype("<i2").tobytes())

shots = {k: {**s, "name": s.get("name", NAMES[s["item"]])} for k, s in story["shots"].items()}
for s in shots.values():
    if "team" in s:
        s["tint"] = {"red": [1.0, 0.1, 0.07], "blue": [0.12, 0.42, 1.0]}[s["team"]]
cut = {"length": round(length, 3), "quiet": [round(quiet, 3), round(drop, 3)], "tag": story.get("tag", ""), "calm": story.get("calm", False), "shots": shots, "voice": voice, "scenes": scenes}
json.dump(cut, open(f"{out}/cut.json", "w"), indent=1)
for s in scenes:
    print(f"{s['at']:6.2f} {s['to'] - s['at']:5.2f}s  {s['shot']}-{s['angle']} from {s['el']} x{s['rate']:.2f}  {s['over']['kind']}", file=sys.stderr)
print(length, quiet, drop, *([] if flop is None else [flop]))
