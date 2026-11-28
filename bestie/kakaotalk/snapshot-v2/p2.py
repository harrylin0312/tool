"""Private adapter to the frozen P2 Repository contract."""
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "native-v2"))
from core.repository import Repository


def wire(value):
    if type(value) is int:
        return str(value)
    if isinstance(value, dict):
        return {key: wire(item) for key, item in value.items()}
    if isinstance(value, list):
        return [wire(item) for item in value]
    return value


def read(repo, generation, after):
    for _ in range(3):
        batch = repo.changes(generation, after)
        snapshot = repo.snapshot()
        if (batch["generation"], batch["end"]) == (snapshot["generation"], snapshot["event_seq"]):
            # P2's private plaintext fingerprint is unnecessary on the wire.
            batch.pop("batch_id")
            batch.pop("requested_generation")
            batch.pop("reset_reason")
            return {"batch": wire(batch), "snapshot": wire(snapshot)}
    raise RuntimeError("P2 advanced between reads. Retry the operation.")


if __name__ == "__main__":
    path, witness, generation, after = sys.argv[1:]
    with Repository(path, witness=witness or None) as repository:
        print(json.dumps(read(repository, generation, int(after)), ensure_ascii=True))
