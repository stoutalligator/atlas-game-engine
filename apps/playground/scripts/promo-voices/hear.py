"""What's said in a recording and when, and where the pauses are (for splits.json): hear.py FILE…

Needs `pip install faster-whisper soundfile`. A transcript can't tell apart words spelled the same (bow, lead, live).
"""
import sys

import numpy as np
import soundfile as sf
from faster_whisper import WhisperModel

m = WhisperModel("small.en", device="cpu", compute_type="int8")
for f in sys.argv[1:]:
    w, r = sf.read(f, dtype="float32", always_2d=True)
    w = w.mean(1)
    x = np.interp(np.arange(int(len(w) * 16000 / r)) * r / 16000, np.arange(len(w)), w).astype("f4")
    words = [z for s in m.transcribe(x, language="en", word_timestamps=True)[0] for z in s.words]
    e = np.array([np.sqrt((x[i : i + 400] ** 2).mean()) for i in range(0, len(x) - 400, 160)])
    edges = np.flatnonzero(np.diff(np.r_[0, e < e.max() * 0.03, 0]))
    print(f, round(len(w) / r, 2), "s")
    print(" ", " ".join(f"{z.word.strip()}[{z.start:.2f}-{z.end:.2f}]" for z in words))
    print("  pauses", [(a / 100, b / 100) for a, b in edges.reshape(-1, 2).tolist() if b - a >= 12])
