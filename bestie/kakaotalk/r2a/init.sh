#!/bin/sh
set -eu
umask 077
case "$1" in real|smoke) ;; *) exit 2;; esac
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
project=$(dirname "$here")
root=${KAKAO_R2A_ROOT:-"$HOME/Library/Application Support/KakaoTalkReaderV2/r2a"}
mkdir -p "$root"
base="$root/$1"
mkdir -m 700 "$base"
(cd "$project/native-v2" && python3 -m core init --repo "$base/demo.sqlite")
python3 - "$base" "$2" <<'PY'
import sys, json
from pathlib import Path
p = Path(sys.argv[1])
p.joinpath("plan.json").write_text(json.dumps({
    "repo": str(p / "demo.sqlite"),
    "port": int(sys.argv[2]),
    "translator": [str(Path.home() / "Library/Application Support/KakaoTalkReaderV2/apple-translate")],
}))
PY
node "$project/live-v2/manage.mjs" init "$base/state" "$base/plan.json" >/dev/null
node "$project/live-v2/manage.mjs" once "$base/state"
node "$project/live-v2/manage.mjs" url "$base/state" > "$base/reader-url.txt"
touch "$base/demo.marker"
