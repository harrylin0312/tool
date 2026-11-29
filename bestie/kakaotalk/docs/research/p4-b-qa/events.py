"""Demonstrate real P2 public projection cannot distinguish historical creations."""
import tempfile
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "native-v2"))
from core.repository import Repository

views, batches, flags = [], [], []
with tempfile.TemporaryDirectory() as directory:
    for historical in (True, False):
        path = Path(directory) / f"repo-{historical}"
        with Repository(path, initialize=True) as repo:
            with repo.transaction(write=True):
                repo.put("10", "message", {"id": "9223372036854775807", "type": 1,
                         "scope": 1, "sent_at": 1795651200, "body": "가상 메시지"},
                         "isolated-fixture", historical)
            view = repo.snapshot()
            batch = repo.changes(repo.generation, 0)
            [event] = repo.replay(repo.generation, 0, 10)
            assert event["kind"] == "message.created"
            views.append({k: v for k, v in view.items() if k != "generation"})
            batches.append({k: v for k, v in batch.items()
                            if k not in {"generation", "requested_generation", "batch_id"}})
            flags.append(event["change"]["historical"])
    assert flags == [True, False]
    assert views[0] == views[1]
    assert batches[0] == batches[1]
    print("PASS: real P2 replay historical flags differ; snapshot and changes content are identical")
