# Trying Chatterbox voices (work in progress)

Working folder ROOT: `dl/cb` = huggingface.co/onnx-community/chatterbox-ONNX (MIT; the q4 language model),
`dl/wh` = Systran/faster-whisper-small.en, `lib` = pip install onnxruntime tokenizers soundfile faster-whisper,
`s` = these files, `out` = the takes.

1. `cb.py ROOT ref.wav NAME EXAGGERATION TEMPERATURE lines seeds threads` speaks lines of `script.json`.
   `ref.wav` sets the voice: use only one we have the right to. The lead voice is the model's own
   `default_voice.wav`, 0.75, 0.8.
2. `pick.py ROOT threads NAME…` transcribes every take and keeps the clearest, liveliest one.
3. `join.py ROOT` joins the picks into one sample a voice.

## The daily cut (voice D, Kokoro `am_fenrir`, Apache-2.0)

1. `say.py ROOT part parts` speaks each phrase of `putty.json` eight ways and scores them; `shout.py ROOT` makes
   the birdie (tune widened and lifted) and the crowd. `picks.json` is the takes chosen.
2. `../promo-build.py ROOT/out picks.json OUT [beat]` times the whole cut to them. With a beat (60/122) it is the
   arcade look: cuts on the beat, pixelfx effects, the Manim chart.
3. `../promo-music.py`, `../promo-edit.cjs`, `../promo-mix.sh` as before.

The arcade look also needs, in the film folder, `fx/` (sheets from github.com/patch-gg/pixelfx, MIT:
`node tools/render.mjs ui/confetti explosions/firework-burst explosions/cartoon-pow pickups/collect-burst --sheet
--no-actor --bg none`) and the clip `recap/` drawn by `../promo-recap.py` (Manim), listed in `clips.json`.
