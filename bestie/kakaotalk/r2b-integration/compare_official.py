"""Read authenticated HTML from stdin; report only ID mappings and aggregate counts."""
from collections import Counter, defaultdict
import json
import os
import re
from pathlib import Path
import sys

from migrate import HistoryHTML, key


def index(text):
    parser = HistoryHTML()
    parser.feed(text)
    grouped = defaultdict(list)
    ids = Counter(row["id"] for row in parser.rows)
    for row in parser.rows:
        identity = key(row["time"], row.get("name"), row.get("original"))
        if identity and row["id"] and ids[row["id"]] == 1:
            grouped[identity].append(row["id"])
    return parser.rows, grouped


def main():
    local, audit = map(Path, sys.argv[1:3])
    expected, lookup = index(local.read_text())
    official, originals = index(sys.stdin.read())
    matches = []
    for identity, old_ids in originals.items():
        new_ids = lookup.get(identity, [])
        if len(old_ids) == len(new_ids) == 1:
            matches.append({"officialId": old_ids[0], "localId": new_ids[0]})
    output = matches
    summary = {}
    if len(sys.argv) > 3:
        bookmark_file, dataset, origin, path = sys.argv[3:]
        with Path(bookmark_file).open("rb") as stream:
            export_bytes = stream.read(65_537)
        if len(export_bytes) > 65_536:
            raise ValueError("Bookmark export too large")
        exported = json.loads(export_bytes)
        if exported.get("origin") != origin or exported.get("path") != path:
            raise ValueError("Bookmark export does not match the authenticated page origin and path")
        legacy_id = re.compile(r"m[0-9]{1,40}\Z")
        ids = exported.get("legacyIds")
        if (not isinstance(ids, list) or not 1 <= len(ids) <= 1024
                or not all(isinstance(value, str) and legacy_id.fullmatch(value) for value in ids)):
            raise ValueError("Unexpected legacy bookmark IDs")
        requested = set(ids)
        pairs = [[row["officialId"], row["localId"]] for row in matches
                 if row["officialId"] in requested and legacy_id.fullmatch(row["localId"])]
        output = {"version": 1, "dataset": dataset, "origin": origin, "path": path,
                  "legacyIds": sorted(requested), "pairs": pairs}
        summary = {"requestedBookmarks": len(requested), "mappedLegacyIds": len(pairs),
                   "unresolvedLegacyIds": len(requested) - len(pairs)}
    fd = os.open(audit, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as stream:
        json.dump(output, stream, ensure_ascii=False)
    print(json.dumps({"officialRows": len(official), "localRows": len(expected),
                      "uniqueExact": len(matches),
                      "unchangedId": sum(row["officialId"] == row["localId"] for row in matches), **summary}))


if __name__ == "__main__":
    main()
