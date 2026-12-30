# Promo videos

Short videos for TikTok, Instagram and YouTube Shorts: 1080 × 1920, 25 to 45 seconds, with captions, the game's own
sounds, a track we made ourselves and **the host**, our voice for every promo.

```bash
apps/playground/scripts/promo.sh birdie out      # writes out/birdie/birdie.mp4
```

Each video is one **story** in `apps/playground/src/promo/stories/`, with its voice in
`apps/playground/scripts/promo-voices/<story>/`:

| Story | What happens |
|---|---|
| `birdie` | The original: a good round, what the game is, and the dare to beat it |
| `head-to-head` | Red and Blue play the same hole; everything each plays is dyed their colour |
| `three-holes` | A whole day, with the score kept along the top |
| `what-would-you-pick` | A, B or C, a countdown, then how each one goes |
| `wrong-tool` | Only the worst picks, until the soccer ball rolls in: GOOOAL! |
| `weird-places` | Glacier, volcano, ocean floor, Moon, sky islands |
| `comeback` | Water, sand, and the host signs off just before it goes in |
| `rough-day` | His worst hole ever, told by a host who's had enough: anyone could beat it |

It films one picture for every frame of the video (about 10 minutes for a new video on four cores). Pictures already in
`out/<story>/film` are kept, so trying a new line or label takes a minute or two. It needs `pnpm install`, ffmpeg,
Playwright's Chromium, and `pip install numpy soundfile`.

## The host

A friendly American man in his late twenties: excited like a fan calling a great moment for his buddies, but grounded.
Made with Qwen3-TTS (Apache-2.0, free to use commercially); he isn't a real person or a copy of one.

- `scripts/promo-voices/host/host.flac` is him reading a whole script. **Don't lose it: it is the voice.** Beside it is the
  crowd that joins his shout.
- `host/tired.flac` is him on a bad day: low, slow and fed up. Passages a story lists under `tired` are said that way.
- `say.py` says anything new as him. It needs `pip install qwen-tts` and the 4.3 GB model
  `Qwen/Qwen3-TTS-12Hz-1.7B-Base` from Hugging Face, and no graphics card.

What we learned getting him to sound natural:

- Give him a few sentences at a time, never single phrases: that's what makes it flow. Cut at his own pauses.
- Say the shout on its own, with a lead-in ("And in! BIRDIE!!!"), and keep the longest, highest one.
- He copies the mood of the recording he's given, not the words: writing sad lines isn't enough, hence `tired.flac`.
- However a story goes, he's back to his lively self for the web address.
- Don't start a scene on a hard "b" or "p" ("Baseball…"): it sounds cut off. Lead into it ("First up, a baseball…").
- Spell words by sound when they can be said two ways. The archery bow is "boh"; a transcript won't show the mistake.
- The address is "games dot study atlas dot com", without "dash". On screen it always has the hyphen.

## A new video

1. **The round.** Put each shot in a new story file under `shots`: `date`, `variant`, `item`, `from` and `swing`, and a `team`
   (`red` or `blue`) in a match. Then `tsx scripts/promo-shots.mts src/promo/stories/<name>.json` fills in how far each
   went and when it landed, hit something or splashed.
2. **The script.** Under `script`, a list of captions for each passage of a few sentences. A passage called `shout…` keeps
   only its last caption (the rest gets the voice going); a caption starting with `*` is shouted at the end of its passage.
   **Watch the shots first**: only say what happens (blame the wind only if the shot gets there without it). Keep a good round off the rough. The game calls rocks and trees both a "trunk".
3. **The voice.** `say.py MODEL TAKES story.json` says each passage a few times, then
   `choose.py TAKES story.json promo-voices/<name>` keeps the best take of each and finds every caption in it. Where it
   prints CHECK, a word may be clipped: find the pause with `hear.py` and correct the time in `phrases.json`. Listen to
   them all: a transcript can't hear a word said the wrong way.
4. **The scenes.** Each one has a `shot`, an `angle` and `el` (from and to, in seconds of the shot, or `"on"` to carry on from
   the scene before), how many captions it `says`, and what's laid over it. It lasts as long as its words, or `min`.
   Angles: `chase`, `green`, `side`, `above`, `look` (standing over the shot) and `fly` (down the whole hole).
   Mark one scene `quiet` (the music holds its breath) and one `drop` (everything lands).
5. Run `promo.sh` and watch it with the sound on. `out/<name>/scenes.txt` lists when every scene is and how fast it plays:
   between 0.7 and 2 times looks natural.

The words over a scene (`over`) are drawn in `src/promo/edit.ts`: `hook`, `title`, `bag`, `shot`, `pick`, `options`, `win`,
`goal` (a `win` with the ball for every O), `signoff` (thanks for watching, too soon), `flop` (a miss: the music dies and the
colour drains, until the `drop`), `map` and `end`, plus a `stamp` on any of them, and a score along the top (`hud`). `tag` is the yellow label beside the
shots: a player's name goes there.

## Another game

These carry over as they are: the host, `say.py`, `choose.py`, `hear.py`, the music, the mix, the captions and the timing.
Two things are Putty's own and need writing for each game: filming it (`src/promo/film.ts`) and the overlays that show its
pieces (`src/promo/edit.ts`).

## Before posting

- Every round in these stories was played by a bot. "Yesterday's best" has to be a real one before it's posted as one.
- Name a player only if they've agreed to it, and never on a bad round like `rough-day`.
