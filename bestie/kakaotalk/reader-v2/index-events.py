"""Read a closed interval of authenticated P2 replay without altering its contract."""
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "native-v2"))
from core.repository import Repository


def arrivals(repo, generation, start, end):
    if repo.generation != generation or not 0 <= start <= end:
        raise ValueError("Invalid generation or interval")
    seq = start
    events = []
    while seq < end:
        rows = repo.replay(generation, seq, 512)
        if not rows:
            raise ValueError("Replay did not reach the authenticated end")
        for row in rows:
            number = row["seq"]
            if number > end:
                raise ValueError("Manifest watermark is absent from replay")
            if row["kind"] == "message.created" and row["change"].get("historical") is False:
                events.append([str(number), row["object_id"]])
            seq = number
            if seq == end:
                break
    # Reuse the Repository witness lock. A concurrent same-generation append is harmless.
    with repo.transaction():
        if repo.generation != generation or repo.watermark() < end:
            raise ValueError("Repository changed while reading arrivals")
    return {"version": 1, "start": str(start), "events": events}


if __name__ == "__main__":
    path, witness, generation, start, end = sys.argv[1:]
    with Repository(path, witness=witness or None) as repo:
        print(json.dumps(arrivals(repo, generation, int(start), int(end))))
