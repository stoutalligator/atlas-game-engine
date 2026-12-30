#!/usr/bin/env bash
# A whole Putty promo video from its story: promo.sh <story> <out dir>
# <story> is a name in src/promo/stories (birdie, head-to-head, …). Leaves <out dir>/<story>.mp4.
# Footage already filmed there is kept, so a change of voice or layout is quick.
# Needs ffmpeg, and python3 with numpy and soundfile. See docs/promo-videos.md.
set -euo pipefail
cd "$(dirname "$0")/.."
name=$1 out=$(realpath -m "$2")/$1
story=src/promo/stories/$name.json
mkdir -p "$out"

# In a few parts at once.
parts() {
  local pids=() i n=${PROMO_PARTS:-3} log=$1
  shift
  for ((i = 0; i < n; i++)); do "$@" "$i/$n" >> "$out/$log.log" 2>&1 & pids+=($!); done
  for i in "${pids[@]}"; do wait "$i" || { tail "$out/$log.log" >&2; exit 1; }; done
}

export PROMO_URL=${PROMO_URL:-http://localhost:5239}
if ! curl -s -o /dev/null -m 5 "$PROMO_URL/promo-edit.html"; then
  setsid npx vite --port "${PROMO_URL##*:}" --strictPort > "$out/server.log" 2>&1 &
  server=$!
  trap 'kill -- -$server 2> /dev/null || true' EXIT
  for _ in $(seq 40); do curl -s -o /dev/null -m 5 "$PROMO_URL/promo-edit.html" && break; sleep 0.5; done
fi

echo "$name 1/5 timing"
read -r length quiet drop flop < <(python3 scripts/promo-build.py "$story" "scripts/promo-voices/$name" "$out" 2> "$out/scenes.txt") ||
  { cat "$out/scenes.txt" >&2; exit 1; }
echo "$name 2/5 footage"
parts film node scripts/promo-film.cjs "$out/cut.json" "$out/film"
echo "$name 3/5 music"
python3 scripts/promo-music.py "$out/music.wav" "$length" "$quiet" "$drop" $flop
echo "$name 4/5 frames"
rm -rf "$out/frames"
parts edit node scripts/promo-edit.cjs "$out/cut.json" "$out/film" "$out/frames"
echo "$name 5/5 sound"
bash scripts/promo-mix.sh "$out/frames" "$out/music.wav" "$out/$name.mp4" "$out/voice.wav"
echo "$out/$name.mp4"
