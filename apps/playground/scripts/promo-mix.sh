#!/usr/bin/env bash
# Puts the frames, the game's sounds, the music and (if there is one) the voice together.
# (loudnorm holds back its last three seconds, so everything is padded first and cut to the picture.)
# promo-mix.sh <frames dir> <music.wav> <out.mp4> [voice.wav]
set -euo pipefail
frames=$1 music=$2 out=$3 voice=${4:-}
secs=$(python3 -c "import glob,sys; print(len(glob.glob(sys.argv[1] + '/*.jpg')) / 30)" "$frames")
in=(-framerate 30 -i "$frames/%05d.jpg" -f s16le -ar 44100 -ac 1 -i "$frames/sfx.raw" -i "$music")
if [ -n "$voice" ]; then
  in+=(-i "$voice")
  # The music steps back whenever the voice speaks.
  mix="[3:a]aresample=44100,apad=pad_dur=6,loudnorm=I=-16:TP=-2,asplit=2[v][key];[2:a]volume=0.5,apad=pad_dur=6[m];[m][key]sidechaincompress=threshold=0.03:ratio=6:attack=15:release=300[md];[1:a]volume=0.8[s];[v][md][s]amix=inputs=3:duration=longest:normalize=0"
else
  mix="[2:a]volume=0.5[m];[1:a]volume=1.1[s];[m][s]amix=inputs=2:duration=longest:normalize=0"
fi
ffmpeg -loglevel error -y "${in[@]}" -filter_complex "$mix,apad=pad_dur=6,loudnorm=I=-14:TP=-1.5,aresample=44100[a]" \
  -map 0:v -map "[a]" -c:v libx264 -preset medium -crf 19 -pix_fmt yuv420p -movflags +faststart \
  -c:a aac -b:a 192k -t "$secs" "$out"
