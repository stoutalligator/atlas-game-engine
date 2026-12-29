# The voice

One take of the whole script by a described person, with single lines said again where needed. Working folder ROOT:
`dl/design` and `dl/base` = Qwen3-TTS 1.7B VoiceDesign and Base (Apache-2.0; `pip install qwen-tts`), `out` = the takes.

1. `qwen.py ROOT NAME seeds threads [bf]` reads `text.json` in one go as the person in `voices.json`. About 4 minutes
   a take. **The voice is `mid2`**; its take is `mid2-1`.
2. `pickup.py ROOT` says changed lines again in that take's voice (the takes are named at the bottom of it). The
   shout is always said on its own.
3. `split.py ROOT/out splits.json OUT` cuts the takes at their own pauses. `shout.py` makes the crowd (Kokoro);
   copy its `crowd*` into OUT.
4. `../promo-build.py OUT OUT/picks.json CUT` times the video, then `promo-music.py`, `promo-edit.cjs`, `promo-mix.sh`.

Listen to words spelled one way and said two (bow, lead, live): a transcript can't tell them apart. Spell them by
sound in `text.json` ("boh").
