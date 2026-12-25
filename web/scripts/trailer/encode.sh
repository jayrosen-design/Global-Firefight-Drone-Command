#!/usr/bin/env bash
# Turns scripts/trailer/frames into the trailer, landing-page clips, README teaser and stills. Run after capture.mjs.
#   bash scripts/trailer/encode.sh [framesDir]
set -euo pipefail
cd "$(dirname "$0")/../.."
F=${1:-scripts/trailer/frames} M=public/media D=docs/trailer S=docs/screenshots
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
FF="ffmpeg -hide_banner -loglevel error -y"
SHOTS=(title front select dispatch split pilot scoop night thermal lidar out debrief end)

join() { for s in "$@"; do ls "$F/$s"/f*.jpg; done | awk '{ printf "file '\''%s'\''\nduration 0.0416667\n", $0 }' | sed "s#file '#file '$PWD/#; s#$PWD//#/#" > "$T/list"; }
# Film grain costs more bits than the picture under it, so it is smoothed out first and the bitrate is capped.
CLEAN="fps=24,hqdn3d=2:1.5:5:5"
x264() { $FF -f concat -safe 0 -i "$T/list" -vf "$CLEAN,$1" -c:v libx264 -preset slow -crf "$2" -maxrate "$3" -bufsize 6M -pix_fmt yuv420p -movflags +faststart "$4"; }
vp9() { $FF -f concat -safe 0 -i "$T/list" -vf "$CLEAN,$1" -c:v libvpx-vp9 -b:v "$3" -crf "$2" -row-mt 1 -threads 4 -cpu-used 4 -pix_fmt yuv420p "$4"; }

clip() { # name, shots…
  local n=$1; shift; join "$@"
  x264 scale=960:-2 25 1500k "$M/$n.mp4" & vp9 scale=960:-2 36 1100k "$M/$n.webm" & wait
  $FF -i "$F/$1/f0040.jpg" -vf scale=960:-2 -q:v 3 "$M/$n.jpg"
}
clip clip-select select
clip clip-dispatch dispatch
clip clip-split split
clip clip-pilot pilot thermal lidar
clip clip-debrief debrief

join "${SHOTS[@]}"
x264 format=yuv420p 22 2600k "$M/trailer.mp4" & vp9 format=yuv420p 34 1900k "$M/trailer.webm" & wait
cp "$M/trailer.mp4" "$D/global-firefight-trailer.mp4"
$FF -i "$F/title/f0050.jpg" -q:v 3 "$M/trailer-poster.jpg"
# README preview: a few seconds each of the front, dispatch, piloting, the night swarm and a fire going out.
$FF -i "$M/trailer.mp4" -an -vf "select='between(t,5.5,8)+between(t,16,18.5)+between(t,28,31.2)+between(t,38,40.2)+between(t,51,54)',setpts=N/24/TB,hqdn3d=3:2:8:8,fps=12,scale=960:-2:flags=lanczos" -c:v libwebp_anim -loop 0 -quality 60 -compression_level 6 "$D/teaser.webp"

for p in "$F"/stills/*.png; do $FF -i "$p" -c:v libwebp -quality 86 "$S/$(basename "$p" .png).webp"; done
# Only the stills the landing page shows.
for n in 02-global-rts-freeplay 06-tactical-ir-white-hot 07-tactical-lidar 08-mission-debrief 09-split-view-feeds 15-blitz-select 16-blitz-flight 21-firefighter-select 22-firefighter-blitz; do
  $FF -i "$F/stills/$n.png" -vf scale=1600:-2:flags=lanczos -c:v libwebp -quality 84 "$M/$n.webp"
done
ls -la "$M" "$D" "$S"
