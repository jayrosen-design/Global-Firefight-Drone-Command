#!/usr/bin/env bash
# Turns scripts/trailer/frames/howto-* into the how-to-play video, one file per cut. Run after howto.mjs.
#   bash scripts/trailer/howto.sh [framesDir]
set -euo pipefail
cd "$(dirname "$0")/../.."
F=$(realpath "${1:-scripts/trailer/frames}") M=public/media
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
FF="ffmpeg -hide_banner -loglevel error -y"

for cut in desktop phone sideways; do
  for take in globe drop refill; do ls "$F/howto-$cut/$take"/f*.jpg; done | awk '{ printf "file '\''%s'\''\nduration 0.0416667\n", $0 }' > "$T/$cut"
  # Film grain is smoothed out first, as in encode.sh; the captions stay sharp.
  IN="-f concat -safe 0 -i $T/$cut -vf fps=24,hqdn3d=2:1.5:5:5 -pix_fmt yuv420p"
  $FF $IN -c:v libx264 -preset slow -crf 24 -maxrate 1600k -bufsize 4M -movflags +faststart "$M/howto-$cut.mp4" &
  $FF $IN -c:v libvpx-vp9 -b:v 1100k -crf 35 -row-mt 1 -threads 4 -cpu-used 3 "$M/howto-$cut.webm" &
  $FF -i "$F/howto-$cut/globe/f0024.jpg" -q:v 4 "$M/howto-$cut.jpg"
done
wait
ls -la "$M"/howto-*
