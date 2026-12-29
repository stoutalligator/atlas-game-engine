#!/usr/bin/env bash
# The whole Putty promo video from a saved round: promo.sh <out dir> [round.json]
# Leaves <out dir>/putty.mp4. Footage already filmed there is kept, so a change of voice or layout takes ~2 minutes.
# Needs ffmpeg, and python3 with numpy and soundfile. See docs/promo-videos.md.
set -euo pipefail
cd "$(dirname "$0")/.."
out=$(realpath -m "$1") round=${2:-src/promo/rounds/sample.json}
voices=scripts/promo-voices
mkdir -p "$out"

# In three parts at once.
parts() {
  local pids=() i
  for i in 0 1 2; do "$@" "$i/3" & pids+=($!); done
  for i in "${pids[@]}"; do wait "$i"; done
}

export PROMO_URL=${PROMO_URL:-http://localhost:5239}
if ! curl -s -o /dev/null -m 5 "$PROMO_URL/promo-edit.html"; then
  setsid npx vite --port "${PROMO_URL##*:}" --strictPort > "$out/server.log" 2>&1 &
  server=$!
  trap 'kill -- -$server 2> /dev/null || true' EXIT
  for _ in $(seq 40); do curl -s -o /dev/null -m 5 "$PROMO_URL/promo-edit.html" && break; sleep 0.5; done
fi

echo "1/5 footage"
parts node scripts/promo-film.cjs "$round" "$out/film"
cp "$round" "$out/film/round.json"
echo "2/5 voice"
python3 $voices/split.py $voices/putty $voices/putty/splits.json "$out/voice"
read -r length quiet drop < <(python3 scripts/promo-build.py "$out/voice" "$out/voice/picks.json" "$out")
echo "3/5 music"
python3 scripts/promo-music.py "$out/music.wav" "$length" "$quiet" "$drop"
echo "4/5 frames"
rm -rf "$out/frames"
PROMO_CUT="$out/cut.json" parts node scripts/promo-edit.cjs "$out/film" "$out/frames"
echo "5/5 sound"
bash scripts/promo-mix.sh "$out/frames" "$out/music.wav" "$out/putty.mp4" "$out/voice.wav"
echo "$out/putty.mp4"
