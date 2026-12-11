#!/bin/bash
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
output="${1:-$root/ios/build}"
mkdir -p "$output"
output="$(cd "$output" && pwd)"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT

app="$temp/Payload/Seele.app"
mkdir -p "$app"
sdk="$(xcrun --sdk iphoneos --show-sdk-path)"
xcrun --sdk iphoneos swiftc -swift-version 5 -parse-as-library -O \
  -sdk "$sdk" -target arm64-apple-ios16.0 \
  "$root"/ios/*.swift -o "$app/Seele"
cp "$root/ios/Info.plist" "$app/Info.plist"
cp "$root/ios/ipad.css" "$app/ipad.css"
cp "$root/dist/assets/icon-180.png" "$app/AppIcon60x60@3x.png"
sips -z 152 152 "$app/AppIcon60x60@3x.png" --out "$app/AppIcon76x76@2x.png" >/dev/null
sips -z 167 167 "$app/AppIcon60x60@3x.png" --out "$app/AppIcon83.5x83.5@2x.png" >/dev/null
plutil -lint "$app/Info.plist"
xcrun lipo "$app/Seele" -verify_arch arm64

version="$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$app/Info.plist")"
ipa="$output/Seele-iOS-$version.ipa"
(cd "$temp" && /usr/bin/zip -qr "$temp/Seele.ipa" Payload)
mv "$temp/Seele.ipa" "$ipa"
/usr/bin/unzip -tq "$ipa"
printf '%s\n' "$ipa"
