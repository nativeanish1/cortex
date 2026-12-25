#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
app=target/release/Cortex.app/Contents
mkdir -p "$app/MacOS" "$app/Resources"
cp target/release/cortex "$app/MacOS/cortex"
cp assets/cortex.icns "$app/Resources/cortex.icns"
version=$(awk -F'"' '/^version = / { print $2; exit }' Cargo.toml)
cat >"$app/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>np.com.guptaanish.Cortex</string>
<key>CFBundleName</key><string>Cortex</string>
<key>CFBundleDisplayName</key><string>Cortex</string>
<key>CFBundleExecutable</key><string>cortex</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleIconFile</key><string>cortex.icns</string>
<key>CFBundleShortVersionString</key><string>$version</string>
<key>CFBundleVersion</key><string>$version</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
(cd target/release && ditto -c -k --keepParent Cortex.app Cortex-macOS.zip)
