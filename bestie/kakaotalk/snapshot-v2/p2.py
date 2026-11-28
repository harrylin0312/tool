"""Private adapter to the frozen P2 Repository contract."""
import hashlib
import json
import os
import tempfile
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


def commit(repo, generation, destination, expected, payload):
    """Keep the P2 witness lock through the public visibility boundary."""
    staged = None
    try:
        if payload:
            with tempfile.NamedTemporaryFile(dir=destination.parent, prefix=".tmp-", delete=False) as handle:
                staged = Path(handle.name)
                os.fchmod(handle.fileno(), 0o644)
                handle.write(payload)
                handle.flush()
                os.fsync(handle.fileno())
        with repo.transaction():
            if repo.generation != generation:
                raise RuntimeError("P2 generation changed")
            try:
                actual = hashlib.sha256(destination.read_bytes()).hexdigest()
            except FileNotFoundError:
                actual = "-"
            if expected != actual:
                raise RuntimeError("Destination changed during publication")
            if staged is not None:
                os.replace(staged, destination)
                fd = os.open(destination.parent, os.O_RDONLY)
                try:
                    os.fsync(fd)
                finally:
                    os.close(fd)
    finally:
        if staged is not None:
            staged.unlink(missing_ok=True)


def main(args):
    mode, path, witness, generation, *options = args
    with Repository(path, witness=witness or None) as repository:
        if mode == "read":
            print(json.dumps(read(repository, generation, int(options[0])), ensure_ascii=True))
        elif mode == "commit":
            destination, expected = options
            commit(repository, generation, Path(destination), expected, sys.stdin.buffer.read())
        else:
            raise ValueError("Unknown adapter mode")


if __name__ == "__main__":
    main(sys.argv[1:])
