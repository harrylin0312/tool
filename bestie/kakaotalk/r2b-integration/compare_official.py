"""Read authenticated HTML from stdin; report only ID mappings and aggregate counts."""
from collections import Counter, defaultdict
import json
import os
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
    local, audit = map(Path, sys.argv[1:])
    expected, lookup = index(local.read_text())
    official, originals = index(sys.stdin.read())
    matches = []
    for identity, old_ids in originals.items():
        new_ids = lookup.get(identity, [])
        if len(old_ids) == len(new_ids) == 1:
            matches.append({"officialId": old_ids[0], "localId": new_ids[0]})
    fd = os.open(audit, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as stream:
        json.dump(matches, stream, ensure_ascii=False)
    print(json.dumps({"officialRows": len(official), "localRows": len(expected),
                      "uniqueExact": len(matches),
                      "unchangedId": sum(row["officialId"] == row["localId"] for row in matches)}))


if __name__ == "__main__":
    main()
