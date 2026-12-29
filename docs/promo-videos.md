# Promo videos

The template for our short videos (TikTok, Instagram, YouTube Shorts): 1080 × 1920, about 35 seconds, with captions, the
game's own sounds, a track we made ourselves and **the host**, our voice for every promo.

```bash
apps/playground/scripts/promo.sh out                 # the sample round
apps/playground/scripts/promo.sh out round.json      # another saved round
```

It writes `out/putty.mp4`. Footage already in `out/film` is kept, so trying a new line takes about a minute. It needs
`pnpm install`, ffmpeg, Playwright's Chromium, and `pip install numpy soundfile`.

## The layout

| Part | On screen | Says |
|---|---|---|
| Hook, 2 s | A flash of each shot, with what it was played with | How good it was: "Three shots. That's all it took." |
| The game, 7 s | Flying down the hole, then the nine sports dealt out | What it is, and the catch: each one only once |
| The play, 14 s | Each shot, its distance counting up | What was picked and where it went |
| The pick | The bag spins and stops on the last item | "Let's go with… a hockey puck!" |
| The wait, 5 s | The last shot rolling, music held back | "It's going… it's going… and in!" |
| The win, 2 s | BIRDIE!, confetti, everyone shouting | The shout |
| The dare, 3 s | The hole's map, with every shot drawn | "Think you can beat three shots on a par four?" |
| The end, 5 s | Can you beat 3?, and the address | Free to play, and where |

The full script is `apps/playground/src/promo/VOICE.md`.

## The host

A friendly American man in his late twenties: excited like a fan calling a great moment for his buddies, but grounded.
Made with Qwen3-TTS (Apache-2.0, free to use commercially); he isn't a real person or a copy of one.

- `scripts/promo-voices/host/host.flac` is him reading a whole script. **Don't lose it: it is the voice.** Beside it is the
  crowd that joins his shout.
- `say.py` says anything new as him. It needs `pip install qwen-tts` and the 4.3 GB model
  `Qwen/Qwen3-TTS-12Hz-1.7B-Base` from Hugging Face, and no graphics card.

What we learned getting him to sound natural:

- Give him a few sentences at a time, never single phrases: that's what makes it flow. Cut at his own pauses.
- Say the shout on its own, with a lead-in ("And in! BIRDIE!!!"), and keep the longest, highest one.
- Spell words by sound when they can be said two ways. The archery bow is "boh"; a transcript won't show the mistake.
- The address is "games dot study atlas dot com", without "dash". On screen it always has the hyphen.

## A new script or round

1. Write the lines into a JSON file and run `say.py MODEL OUT lines.json`; keep the best of each four.
2. `hear.py` prints when each word and pause falls. Save the kept takes as FLAC in `scripts/promo-voices/putty/` and put
   the times and caption words in `splits.json` there.
3. Run `promo.sh`, watch it with the sound on, and update `VOICE.md`.

`promo-build.py` sets the timing and is written for a par four finished in three shots, like the sample. A different number
of shots needs its shot scenes (`s1-…`, `s2-…`, `s3-…`) and lines changed to match. Item names, the "yesterday's best"
tag and the final "beat 3" are filled in from the round and `cut` in the same file.

## Another game

These carry over as they are: the host, `say.py`, `split.py`, `hear.py`, the music, the mix, the captions and the order of the
layout. Two things are Putty's own and need writing for each game: filming it (`src/promo/film.ts`, `promo-film.cjs`) and its
scenes in `src/promo/edit.ts`.

## Before posting

- The sample round was played by a bot and says SAMPLE. Never post it as a player's.
- Name a player only if they've agreed to it.
