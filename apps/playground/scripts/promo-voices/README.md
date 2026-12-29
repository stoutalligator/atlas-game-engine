# Trying Chatterbox voices (work in progress)

Working folder ROOT: `dl/cb` = huggingface.co/onnx-community/chatterbox-ONNX (MIT; the q4 language model),
`dl/wh` = Systran/faster-whisper-small.en, `lib` = pip install onnxruntime tokenizers soundfile faster-whisper,
`s` = these files, `out` = the takes.

1. `cb.py ROOT ref.wav NAME EXAGGERATION TEMPERATURE lines seeds threads` speaks lines of `script.json`.
   `ref.wav` sets the voice: use only one we have the right to. The lead voice is the model's own
   `default_voice.wav`, 0.75, 0.8.
2. `pick.py ROOT threads NAME…` transcribes every take and keeps the clearest, liveliest one.
3. `join.py ROOT` joins the picks into one sample a voice.
