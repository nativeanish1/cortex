#!/bin/sh
# Register the current Cortex build for the current desktop user.
set -eu
cd "$(dirname "$0")/.."
root=$(pwd -P)
if [ ! -x "$root/target/release/cortex" ]; then cargo build --release --locked; fi
share=${XDG_DATA_HOME:-"$HOME/.local/share"}
id=np.com.guptaanish.Cortex
mkdir -p "$share/applications" "$share/icons/hicolor/scalable/apps"
install -m 644 assets/cortex.svg "$share/icons/hicolor/scalable/apps/$id.svg"
for size in 16 24 32 48 64 128 256 512; do
    dir="$share/icons/hicolor/${size}x${size}/apps"
    mkdir -p "$dir"
    install -m 644 "assets/cortex-$size.png" "$dir/$id.png"
done
cat >"$share/applications/$id.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Cortex
Comment=Connect notes, websites and PDFs on a visual board
Exec="$root/target/release/cortex"
Icon=$id
Terminal=false
StartupWMClass=cortex
Categories=Office;
Keywords=notes;whiteboard;research;
DESKTOP
if command -v update-desktop-database >/dev/null; then
    update-desktop-database "$share/applications"
fi
