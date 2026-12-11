#!/bin/sh
set -eu
app="$1"
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
product=$(dirname "$here")
test ! -e "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources/product/live-v2" "$app/Contents/Resources/product/native-v2" "$app/Contents/Resources/product/media-v2"
cp "$here/Info.plist" "$app/Contents/Info.plist"
cp "$product/live-v2/worker.py" "$app/Contents/Resources/product/live-v2/"
cp "$product/media-v2/reactions.py" "$app/Contents/Resources/product/media-v2/"
cp -R "$product/native-v2/core" "$app/Contents/Resources/product/native-v2/"
cache=$(mktemp -d "/private/tmp/kakao-capture-swift.XXXXXX")
trap 'rm -rf "$cache"' EXIT
xcrun swiftc -module-cache-path "$cache" -swift-version 5 -parse-as-library "$here/CaptureLab.swift" "$here/CaptureMenu.swift" -o "$app/Contents/MacOS/CaptureLab"
codesign --force --sign "${KAKAO_CAPTURE_SIGN_IDENTITY:--}" --identifier local.kakaotalkreader.capturelab.integration "$app"
codesign --verify --strict "$app"
