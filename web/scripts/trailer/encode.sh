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
x264() { $FF -f concat -safe 0 -i "$T/list" -vf "fps=24,$1" -c:v libx264 -preset slow -crf "$2" -pix_fmt yuv420p -movflags +faststart "$3"; }
vp9() { $FF -f concat -safe 0 -i "$T/list" -vf "fps=24,$1" -c:v libvpx-vp9 -b:v 0 -crf "$2" -row-mt 1 -cpu-used 3 -pix_fmt yuv420p "$3"; }

clip() { # name, shots…
  local n=$1; shift; join "$@"
  x264 scale=960:-2 25 "$M/$n.mp4" & vp9 scale=960:-2 36 "$M/$n.webm" & wait
  $FF -i "$F/$1/f0040.jpg" -vf scale=960:-2 -q:v 3 "$M/$n.jpg"
}
clip clip-select select
clip clip-dispatch dispatch
clip clip-split split
clip clip-pilot pilot thermal lidar
clip clip-debrief debrief

join "${SHOTS[@]}"
x264 format=yuv420p 21 "$M/trailer.mp4" & vp9 format=yuv420p 34 "$M/trailer.webm" & wait
cp "$M/trailer.mp4" "$D/global-firefight-trailer.mp4"
$FF -i "$F/title/f0050.jpg" -q:v 3 "$M/trailer-poster.jpg"
join pilot out
$FF -f concat -safe 0 -i "$T/list" -vf "fps=10,scale=560:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=160[p];[b][p]paletteuse=dither=bayer:bayer_scale=4" "$D/teaser.gif"

for p in "$F"/stills/*.png; do $FF -i "$p" -c:v libwebp -quality 86 "$S/$(basename "$p" .png).webp"; done
# Only the stills the landing page shows.
for n in 02-global-rts-freeplay 06-tactical-ir-white-hot 07-tactical-lidar 08-mission-debrief 09-split-view-feeds; do
  $FF -i "$F/stills/$n.png" -vf scale=1600:-2:flags=lanczos -c:v libwebp -quality 84 "$M/$n.webp"
done
ls -la "$M" "$D" "$S"
