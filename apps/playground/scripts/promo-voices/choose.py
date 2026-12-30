"""Keeps the best take of each passage and finds each caption in it.

choose.py TAKES stories/<name>.json voice.json OUT
Reads TAKES/<story>-<passage>-<n>.wav as say.py wrote them. Writes the kept takes as FLAC and phrases.json: every caption
in order, with where it's said. Needs `pip install faster-whisper soundfile`. A transcript can't tell apart words spelled
the same (bow, lead, live).
"""
import difflib
import glob
import json
import os
import re
import sys

import numpy as np
import soundfile as sf
from faster_whisper import WhisperModel

takes, story, out = sys.argv[1:4]
model = sys.argv[4] if len(sys.argv) > 4 else "small.en"
name = os.path.basename(story).removesuffix(".json")
tired = json.load(open(story)).get("tired", [])
script = json.load(open(story))["script"]
m = WhisperModel(model, device="cpu", compute_type="int8")
os.makedirs(out, exist_ok=True)

SAME = {"0": "zero", "1": "one", "2": "two", "3": "three", "4": "four", "5": "five", "6": "six", "7": "seven", "8": "eight",
        "9": "nine", "12": "twelve", "60": "sixty", "70": "seventy", "100": "hundred", "500": "five hundred",
        "boh": "bow", "bo": "bow", "beau": "bow", "meter": "meters", "airplane": "plane", "paper": "", "a": "", "studyatlas": "study atlas", "alright": "right"}


def words(text):
    text = text.lower().replace("games.study-atlas.com", "games dot study atlas dot com").replace("study-atlas", "study atlas")
    text = re.sub(r"\.(com|study)", r" dot \1", text).replace("-", " ")
    r = []
    for w in re.findall(r"[a-z0-9']+", text):
        r += SAME.get(w, w).split()
    return r


def pitch(x, middle=False):
    """How much the voice moves up and down, in semitones (or how high it is in the middle)."""
    f = []
    for i in range(0, len(x) - 640, 320):
        a = x[i : i + 640] - x[i : i + 640].mean()
        if np.sqrt((a**2).mean()) < 0.02:
            continue
        c = np.correlate(a, a, "full")[639:]
        k = 16000 // 380 + int(np.argmax(c[16000 // 380 : 16000 // 75]))
        if c[k] > 0.45 * c[0]:
            f.append(12 * np.log2(16000 / k))
    return float(np.median(f) if middle else np.std(f)) if len(f) > 5 else 0.0


phrases = []
for part, captions in script.items():
    want, owner = [], []
    for i, c in enumerate(captions):
        for w in words(c):
            want.append(w)
            owner.append(i)
    best = None
    for f in sorted(glob.glob(f"{takes}/{name}-{part}-*.wav")):
        w, r = sf.read(f, dtype="float32")
        x = np.interp(np.arange(int(len(w) * 16000 / r)) * r / 16000, np.arange(len(w)), w).astype("f4")
        heard, spans = [], []
        for s in m.transcribe(x, language="en", word_timestamps=True)[0]:
            for z in s.words:
                for t in words(z.word):
                    heard.append(t)
                    spans.append((z.start, z.end))
        d = difflib.SequenceMatcher(None, want, heard, autojunk=False)
        # (A long silence, or rushing, counts against it.)
        # A lively voice is best, or a low one for a passage that's tired of it all.
        mood = 0.02 * (90 - pitch(x, True)) if part in tired else 0.02 * min(6, pitch(x))
        score = d.ratio() + mood - 0.01 * abs(len(x) / 16000 / max(1, len(want)) - 0.42) * 10
        print(f"  {os.path.basename(f)} {len(x) / 16000:.1f}s match {d.ratio():.2f} moves {pitch(x):.1f} -> {score:.3f}  {' '.join(heard)}")
        if best is None or score > best[0]:
            best = (score, f, w, r, x, d, spans, heard)
    if not best:
        sys.exit(f"{name}: {part} hasn't been recorded")
    _, f, w, r, x, d, spans, heard = best
    print(part, "keeps", os.path.basename(f))
    sf.write(f"{out}/{part}.flac", w, r)
    # When each wanted word is said (those it misheard are guessed from their neighbours).
    at = [None] * len(want)
    for a, b, n in d.get_matching_blocks():
        for k in range(n):
            at[a + k] = spans[b + k]
    known = [k for k, v in enumerate(at) if v]
    start = np.interp(range(len(want)), known, [at[k][0] for k in known])
    end = np.interp(range(len(want)), known, [at[k][1] for k in known])
    e = np.array([np.sqrt((x[i : i + 400] ** 2).mean()) for i in range(0, max(1, len(x) - 400), 80)])
    cuts = [0.0]
    for i in range(1, len(captions)):
        k = owner.index(i)
        # The quietest moment around the join.
        lo, hi = max(cuts[-1] + 0.15, end[k - 1] - 0.18), max(start[k] + 0.12, end[k - 1] + 0.05)
        q = e[int(lo * 200) : max(int(lo * 200) + 1, int(hi * 200))]
        smooth = np.convolve(q, np.ones(5) / 5, "same") if len(q) > 5 else q
        cuts.append(round(float(lo + np.argmin(smooth) / 200 + 0.012), 3))
    # A cut anywhere but in a pause clips a word: look at it with hear.py and correct phrases.json.
    for c, text in zip(cuts[1:], captions[1:]):
        if e[int(c * 200)] > 0.12 * np.sqrt((x**2).mean()):
            print(f"  CHECK {part} {c}: no pause before {text!r}")
    cuts.append(round(len(w) / r, 3))
    rows = [{"file": part, "from": cuts[i], "to": cuts[i + 1], "text": c.lstrip("*")} for i, c in enumerate(captions)]
    if part.startswith("shout") or captions[-1].startswith("*"):
        rows[-1].update(shout=True, crowd=[])
        if part.startswith("shout"):
            # Only the shout itself is used: what comes before is there to get the voice going.
            rows = rows[-1:]
        for k, g in enumerate(x for x in sorted(glob.glob(f"{takes}/{name}-{part}-*.wav")) if x != f):
            y, r2 = sf.read(g, dtype="float32")
            sf.write(f"{out}/{part}-crowd{k}.flac", y, r2)
            rows[-1]["crowd"].append({"file": f"{part}-crowd{k}", "share": round(cuts[-2] / cuts[-1], 3)})
    phrases += rows
json.dump(phrases, open(f"{out}/phrases.json", "w"), indent=1)
