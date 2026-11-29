"""Read a closed interval of authenticated P2 replay without altering its contract."""
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "native-v2"))
from core.repository import Repository


def arrivals(repo, generation, start, end):
    events = []
    # Use the same generation and sequence predicates as Repository.replay, inside
    # one witness-verified read transaction. replay() opens its own transaction.
    with repo.transaction():
        if repo.generation != generation or not 0 <= start <= end <= repo.watermark():
            raise ValueError("Invalid generation or interval")
        if end and repo.db.execute(
            "SELECT 1 FROM events WHERE generation=? AND seq=?", (generation, end)
        ).fetchone() is None:
            raise ValueError("Manifest watermark is absent from replay")
        for row in repo.db.execute(
            """SELECT seq, object_id, change FROM events
               WHERE generation=? AND seq>? AND seq<=? AND kind='message.created'
               ORDER BY seq""",
            (generation, start, end),
        ):
            if json.loads(row["change"]).get("historical") is False:
                events.append([str(row["seq"]), row["object_id"]])
    return {"version": 1, "start": str(start), "events": events}


if __name__ == "__main__":
    path, witness, generation, start, end = sys.argv[1:]
    with Repository(path, witness=witness or None) as repo:
        print(json.dumps(arrivals(repo, generation, int(start), int(end))))
