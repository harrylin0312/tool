#!/bin/sh
# Keep the P3 module at its frozen relative URL.
set -eu
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
out=$1
mkdir "$out"
mkdir "$out/reader-v2" "$out/snapshot-v2"
for file in index.html reader-corgi-32.png reader-corgi-180.png reader-corgi-192.png ui.mjs appearance.mjs appearance.css media-reference.mjs media-attachment.mjs media-view.mjs media-assets.mjs demand-art.mjs reaction-proof.mjs release-index.mjs publication-proof.mjs arrival-chain.mjs deployment.mjs controller.mjs adapter.mjs history-attachment.mjs history-loader.mjs arrivals.mjs reading.mjs bookmarks.mjs cache.mjs authenticity.mjs live-transport.mjs live-settings.mjs sw.js; do
  cp "$here/$file" "$out/reader-v2/"
done
cp -R "$here/backgrounds" "$out/reader-v2/"
cp "$here/../snapshot-v2/protocol.mjs" "$out/snapshot-v2/"
