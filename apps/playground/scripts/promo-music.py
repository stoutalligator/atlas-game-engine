"""The promo track: an original, upbeat loop with no lyrics, synthesised here (nothing to license).

python3 promo-music.py out.wav SECONDS [quiet_from quiet_to [flop]]
Between the quiet times the drums and tune drop out for suspense; everything lands again after.
With a flop between them, the music dies there: wind, a cricket and a sorry trombone until the quiet ends.
"""
import sys
import wave

import numpy as np

SR = 44100
BPM = 122
BEAT = 60 / BPM
out, secs = sys.argv[1], float(sys.argv[2])
q0, q1 = (float(sys.argv[3]), float(sys.argv[4])) if len(sys.argv) > 4 else (1e9, 1e9)
flop = float(sys.argv[5]) if len(sys.argv) > 5 else None
n = int(secs * SR)
mix = np.zeros((n + SR * 3, 2))
pump = np.ones(n + SR * 3)
rng = np.random.default_rng(7)
hz = lambda m: 440 * 2 ** ((m - 69) / 12)


def put(at, sig, gain=1.0, pan=0.0):
    i = int(round(at * SR))
    if i >= n or i < 0:
        return
    sig = sig[: len(mix) - i]
    mix[i : i + len(sig), 0] += sig * gain * (1 - max(0, pan))
    mix[i : i + len(sig), 1] += sig * gain * (1 + min(0, pan))


def t_(d):
    return np.arange(int(d * SR)) / SR


def kick():
    t = t_(0.3)
    return np.sin(2 * np.pi * (48 * t + 32 * (1 - np.exp(-t * 30)) / 6)) * np.exp(-t * 11)


def smooth(x, k):
    return np.convolve(x, np.ones(k) / k, "same")


def clap():
    t = t_(0.2)
    x = rng.standard_normal(len(t))
    x = smooth(x, 4) - smooth(x, 30)
    env = sum(np.exp(-np.maximum(0, t - d) * 40) * (t >= d) for d in (0, 0.011, 0.023))
    return x * env * 0.6


def hat(d=0.05):
    t = t_(d * 3)
    x = rng.standard_normal(len(t))
    return (x - smooth(x, 5)) * np.exp(-t / d * 2)


def pluck(m, d=0.42):
    """A marimba-like pluck."""
    t = t_(d)
    f = hz(m)
    x = np.sin(2 * np.pi * f * t) * np.exp(-t * 8)
    x += 0.35 * np.sin(2 * np.pi * f * 4 * t) * np.exp(-t * 26)
    x += 0.16 * np.sin(2 * np.pi * f * 2 * t) * np.exp(-t * 13)
    return x * np.minimum(1, t * 500)


def bass(m, d):
    t = t_(d)
    x = sum(np.sin(2 * np.pi * hz(m) * k * t) / k**1.6 for k in (1, 2, 3, 4))
    return x * np.minimum(1, t * 200) * np.minimum(1, (d - t) * 60) * np.exp(-t * 1.6)


def pad(ms, d):
    t = t_(d)
    x = sum(np.sin(2 * np.pi * hz(m) * k * t * c) / k**2 for m in ms for k in (1, 2, 3) for c in (0.997, 1.003))
    return x * np.minimum(1, t * 6) * np.minimum(1, (d - t) * 6)


# G, D, Em, C: a bar each. The hook is a two-bar call and its answer.
CHORDS = [(43, (67, 71, 74)), (38, (66, 69, 74)), (40, (67, 71, 76)), (36, (67, 72, 76))]
TUNE = [
    [(0, 79), (0.75, 79), (1.5, 83), (2.5, 81), (3, 79)],
    [(0, 78), (0.75, 78), (1.5, 81), (2.5, 74)],
    [(0, 76), (0.75, 76), (1.5, 79), (2.5, 78), (3, 76), (3.5, 74)],
    [(0, 76), (1, 79), (1.5, 81), (2.5, 83), (3, 84), (3.5, 86)],
]
# The birdie falls on the first beat of the tune.
SHIFT = (-q1) % (16 * BEAT) if q1 < 1e8 else 0
bars = int((secs + SHIFT) / (4 * BEAT)) + 1
for b in range(bars):
    t0 = b * 4 * BEAT - SHIFT
    root, ch = CHORDS[b % 4]
    still = lambda at: q0 <= at < q1 - 1e-4
    if not still(t0 + 2 * BEAT):
        put(t0, pad(ch, 4 * BEAT), 0.035)
    for s in range(8):
        at = t0 + s * BEAT / 2
        if still(at):
            # Suspense: only a ticking.
            if flop is None or at < flop:
                put(at, hat(0.02), 0.1, 0.2)
            continue
        if s % 2 == 0:
            put(at, kick(), 0.75)
            i = max(0, int(at * SR))
            dip = 1 - 0.5 * np.exp(-t_(0.3) * 12)
            pump[i : i + len(dip)] = np.minimum(pump[i : i + len(dip)], dip[: len(pump) - i])
        if s % 4 == 2:
            put(at, clap(), 0.5)
        put(at + BEAT / 4, hat(), 0.09, 0.3)
        put(at, hat(0.03), 0.07, -0.3)
        put(at + (BEAT / 4 if s % 2 else 0), bass(root + (12 if s % 4 == 3 else 0), BEAT * 0.42), 0.26)
        m = ch[(s * 2) % 3]
        put(at + BEAT / 4, pluck(m, 0.25), 0.1, -0.5 if s % 2 else 0.5)
    for beat, m in TUNE[b % 4]:
        at = t0 + beat * BEAT
        if not still(at):
            put(at, pluck(m), 0.27, 0.1)
            put(at + BEAT * 0.75, pluck(m, 0.3), 0.06, -0.6)
if q1 < 1e8:
    # A rise into it, a breath of nothing, then a crash and a crowd.
    d = min(2.4 if flop is None else 1.1, q1 - q0)
    t = t_(d)
    x = rng.standard_normal(len(t))
    x = (x - smooth(x, 9)) * (t / d) ** 2.5 * 0.16 + np.sin(2 * np.pi * np.cumsum(180 * 2 ** (2.2 * t / d)) / SR) * (t / d) ** 2 * 0.09
    x[-int(0.07 * SR) :] = 0
    put(q1 - d, x)
    t = t_(2.6)
    x = rng.standard_normal(len(t))
    put(q1, (x - smooth(x, 4)) * np.exp(-t * 3.2), 0.3)
    put(q1, np.sin(2 * np.pi * (42 * t + 5 * (1 - np.exp(-t * 18)))) * np.exp(-t * 4), 0.8)
    for k in range(26 if flop is None else 0):
        # (Voices in a crowd: noise through a mouth, each wavering its own way.)
        x = rng.standard_normal(len(t))
        f = rng.uniform(500, 1500)
        c = np.cos(2 * np.pi * f * t + 3 * np.sin(2 * np.pi * rng.uniform(3, 7) * t + k))
        put(q1 + rng.uniform(0, 0.12), smooth(x, 90) * c * np.minimum(1, t * 9) * np.exp(-t * 1.5), 0.32, rng.uniform(-0.8, 0.8))
if flop is not None:
    # Someone pulls the plug.
    t = t_(0.7)
    f = 330 * (1 - t / 0.75) ** 1.6
    x = sum(np.sin(2 * np.pi * np.cumsum(f * k) / SR) / k for k in (1, 1.5, 2, 3))
    put(flop, x * (1 - t / 0.7) ** 0.5, 0.16)
    d = q1 - flop
    t = t_(d)
    x = smooth(smooth(rng.standard_normal(len(t)), 60), 40)
    put(flop, x / np.abs(x).max() * (0.6 + 0.4 * np.sin(2 * np.pi * 0.31 * t)) * np.minimum(1, t * 0.8) * np.minimum(1, (d - t) * 3), 0.16)
    # One cricket.
    for k in range(int((d - 1) / 1.15)):
        for j in range(3):
            t = t_(0.045)
            put(flop + 0.95 + k * 1.15 + j * 0.065, np.sin(2 * np.pi * 4300 * t) * np.sin(np.pi * t / 0.045), 0.07, 0.5)
    # Wah, wah, wah, waaah.
    for k, m in enumerate((58, 57, 56, 55)):
        long = 1.1 if k == 3 else 0.3
        t = t_(long)
        f = hz(m) * (1 + (0.018 * np.sin(2 * np.pi * 5.5 * t) if k == 3 else 0)) * (1 - 0.03 * (t / long) ** 3)
        p = 2 * np.pi * np.cumsum(f) / SR
        wah = 0.35 + 0.65 * np.sin(np.pi * np.minimum(1, t / long)) ** 0.7
        x = sum(np.sin(p * h) / h**1.1 * (1 if h < 3 else wah ** (h / 2)) for h in range(1, 10))
        put(flop + 3.1 + k * 0.36, x * np.minimum(1, t * 40) * np.minimum(1, (long - t) * 14), 0.1)
mix *= pump[:, None] ** 0.6
mix = np.tanh(mix[:n] * 1.15)
fade = np.minimum(1, np.arange(n)[::-1] / (0.9 * SR))
mix = mix * fade[:, None] * 0.8 / np.abs(mix).max()
with wave.open(out, "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((mix * 32767).astype("<i2").tobytes())
