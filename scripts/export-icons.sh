#!/bin/sh
# Run after changing assets/cortex.svg. Requires librsvg, ImageMagick and Python 3.
set -eu
cd "$(dirname "$0")/../assets"
for n in 16 24 32 48 64 128 256 512 1024; do
    rsvg-convert -w "$n" -h "$n" cortex.svg -o "cortex-$n.png"
done
magick cortex-16.png cortex-24.png cortex-32.png cortex-48.png cortex-64.png cortex-128.png cortex-256.png cortex.ico
# The ICNS container stores PNG data in big-endian, length-prefixed chunks.
python3 - <<'PY'
from pathlib import Path
from struct import pack
def chunk(code, data):
    return pack(">4sI", code, len(data) + 8) + data
sizes = {b"icp4":16, b"icp5":32, b"icp6":64, b"ic07":128, b"ic08":256,
         b"ic09":512, b"ic10":1024, b"ic11":32, b"ic12":64, b"ic13":256, b"ic14":512}
icons = [chunk(code, Path(f"cortex-{size}.png").read_bytes()) for code,size in sizes.items()]
Path("cortex.icns").write_bytes(chunk(b"icns", b"".join(icons)))
PY
