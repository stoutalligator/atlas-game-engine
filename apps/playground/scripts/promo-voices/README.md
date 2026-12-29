# The voice

Working folder ROOT: `lib` = pip install onnxruntime kokoro-onnx soundfile faster-whisper, `lib4` = pyworld,
`k` = the Kokoro model (Apache-2.0), `dl/wh` = Systran/faster-whisper-small.en, `s` = these files, `out` = the takes.

1. `say.py ROOT part parts` speaks each phrase of `putty.json` eight ways and scores them (`pick.py`); `shout.py ROOT`
   makes the birdie and the crowd. `picks.json` is the takes chosen.
2. `../promo-build.py ROOT/out picks.json OUT` times the whole cut to them.
3. `../promo-music.py`, `../promo-edit.cjs`, `../promo-mix.sh` make the video.

## The voice now: the whole script in one take

1. `qwen.py ROOT NAME seeds threads [bf]` reads `text.json` in one go as the person described in `voices.json`, with
   Qwen3-TTS VoiceDesign (Apache-2.0; `pip install qwen-tts`, the model in `ROOT/dl/design`). About 4 minutes a take.
   The one used is `mid1`.
2. `pickup.py` says single lines again in the voice of a take (Qwen3-TTS Base, in `ROOT/dl/base`): the birdie.
3. `split.py` cuts the take at its own pauses (`splits.json`), and `promo-build.py` times the video to it, keeping
   those pauses wherever the picture allows. `crowd.json` and the crowd come from `shout.py`.
