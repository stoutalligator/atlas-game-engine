# The voice

Working folder ROOT: `lib` = pip install onnxruntime kokoro-onnx soundfile faster-whisper, `lib4` = pyworld,
`k` = the Kokoro model (Apache-2.0), `dl/wh` = Systran/faster-whisper-small.en, `s` = these files, `out` = the takes.

1. `say.py ROOT part parts` speaks each phrase of `putty.json` eight ways and scores them (`pick.py`); `shout.py ROOT`
   makes the birdie and the crowd. `picks.json` is the takes chosen.
2. `../promo-build.py ROOT/out picks.json OUT` times the whole cut to them.
3. `../promo-music.py`, `../promo-edit.cjs`, `../promo-mix.sh` make the video.
