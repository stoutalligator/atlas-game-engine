"""Speaks the script: python3 promo-voice.py MODEL cut.json VOICE SPEED OUT_DIR [TAKES]

MODEL holds Supertonic 3 (its .onnx files, tts.json, unicode_indexer.bin, voice.bin); needs numpy,
onnxruntime and the supertonic package. VOICE is 0-9. Every sentence is a take of its own, spoken TAKES
times over; the one kept is lively and clear. Writes line<N>.wav and parts.json (when each sentence starts).
"""
import json
import re
import sys
import wave
from difflib import SequenceMatcher

import numpy as np
import onnxruntime as ort
from supertonic.core import Style, Supertonic, UnicodeProcessor

try:
    from pocketsphinx import Decoder
except ImportError:
    Decoder = None

model, cut, voice, speed, out, *more = sys.argv[1:]
voice, speed, takes = int(voice), float(speed), int(more[0]) if more else 5
index = f"{out}/indexer.json"
json.dump(np.fromfile(f"{model}/unicode_indexer.bin", "<i4").tolist(), open(index, "w"))
opts = ort.SessionOptions()
opts.intra_op_num_threads = 2


def net(name):
    return ort.InferenceSession(f"{model}/{name}.onnx", opts, providers=["CPUExecutionProvider"])


tts = Supertonic(
    json.load(open(f"{model}/tts.json")),
    UnicodeProcessor(index),
    *map(net, ("duration_predictor", "text_encoder", "vector_estimator", "vocoder")),
)
raw = open(f"{model}/voice.bin", "rb").read()
dims, data = np.frombuffer(raw[:48], "<i8"), np.frombuffer(raw[48:], "<f4")
n = int(np.prod(dims[:3]))
tune, pace_of = data[:n].reshape(dims[:3]), data[n:].reshape(dims[0], *dims[-2:])
style = Style(tune[voice : voice + 1], pace_of[voice : voice + 1])
RATE = tts.sample_rate


def pitches(w):
    found = []
    for i in range(0, len(w) - 2048, 1024):
        x = w[i : i + 2048]
        if np.sqrt((x**2).mean()) < 0.03:
            continue
        spec = np.abs(np.fft.rfft(x, 4096)) ** 2
        a = np.fft.irfft(spec)
        lo, hi = RATE // 420, RATE // 75
        k = lo + int(a[lo:hi].argmax())
        if a[k] > 0.5 * a[0]:
            found.append(np.log2(RATE / k))
    return np.array(found)


def say(text, seed, pace):
    np.random.seed(seed)
    w, d = tts([text], style, 12, pace, "en")
    w = np.asarray(w).reshape(-1)[: int(float(np.ravel(d)[0]) * RATE)]
    loud = np.flatnonzero(np.abs(w) > 0.012)
    return w[max(0, loud[0] - int(0.03 * RATE)) : loud[-1] + int(0.08 * RATE)]


def plain(text):
    return re.sub(r"[^a-z ]", "", text.lower().replace("metre", "meter")).split()


def clear(w, text):
    """The share of the words a speech recogniser makes out, 0 to 1 (0 for all if it isn't installed)."""
    if not Decoder:
        return 0
    k = max(1, RATE // 16000)
    soft = np.convolve(w, np.ones(k) / k, "same")
    x = np.interp(np.arange(int(len(w) * 16000 / RATE)) * RATE / 16000, np.arange(len(w)), soft)
    d = Decoder(samprate=16000, loglevel="FATAL")
    d.start_utt()
    d.process_raw((x / np.abs(x).max() * 30000).astype("<i2").tobytes(), full_utt=True)
    d.end_utt()
    return SequenceMatcher(None, plain(text), plain(d.hyp().hypstr if d.hyp() else "")).ratio()


def best(text):
    # (A shout is held a little longer.)
    pace = speed * (0.88 if len(text) < 12 else 1)
    tries = [say(text, s, pace) for s in range(1, takes + 1)]
    usual = np.median([len(w) for w in tries])

    def life(w):
        p = pitches(w)
        if len(p) < 3 or abs(len(w) / usual - 1) > 0.12:
            return -1
        lo, mid, hi = np.percentile(p, (10, 50, 90))
        return min(0.9, hi - lo) + 0.5 * mid + 1.2 * clear(w, text)

    return max(tries, key=life)


parts = []
for i, v in enumerate(json.load(open(cut))["voice"]):
    sentences = re.findall(r"[^.?!]+[.?!]+", v["text"])
    line, marks = [], []
    at = 0.0
    for j, s in enumerate(map(str.strip, sentences)):
        w = best(s)
        w = w / np.abs(w).max() * 0.9
        if j:
            gap = np.zeros(int(0.13 * RATE))
            line.append(gap)
            at += len(gap) / RATE
        marks.append({"at": round(at, 3), "to": round(at + len(w) / RATE, 3), "text": s})
        line.append(w)
        at += len(w) / RATE
    parts.append(marks)
    with wave.open(f"{out}/line{i}.wav", "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes((np.concatenate(line) * 32767).astype("<i2").tobytes())
json.dump(parts, open(f"{out}/parts.json", "w"), indent=1)
print("voice", voice, [m[-1]["to"] for m in parts])
