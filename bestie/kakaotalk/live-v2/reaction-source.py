"""Collect paired reactions from the same approved Kakao source as Live capture."""
import json
from pathlib import Path
import sys
import tempfile

from worker import ApprovedSnapshot, Repository
from core.authority import origin
from core.source import capture
from core.model import object_id

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "media-v2"))
from reactions import scan

root = Path(sys.argv[1])
config = json.loads((root / "settings.json").read_text())
source = config.get("reactionCapture") or config["capture"]
with tempfile.TemporaryDirectory(dir=root, prefix="reactions-") as temp:
    snapshot = Path(temp) / "sealed"
    with Repository(config["repo"], witness=config.get("witness")) as repo:
        path = Path(source["database"]).resolve(strict=True)

        def binding():
            with repo.transaction():
                record = repo.witness_record.get("capture")
                if not record or record["path"] != str(path) or record["generation"] != source["generation"]:
                    raise ValueError("Unbound reaction source")
                return repo.generation, record["origin"]

        generation, expected_origin = binding()
        if origin(path) != expected_origin:
            raise ValueError("Reaction source changed")
        capture(path, snapshot, source["generation"])
        if binding() != (generation, expected_origin) or origin(path) != expected_origin:
            raise ValueError("Reaction source changed during snapshot")
    with ApprovedSnapshot(snapshot, source).open() as reader:
        if reader.origin_token != expected_origin:
            raise ValueError("Reaction snapshot origin changed")
        rows = [[object_id(reader.room, "message", target), str(revision), counts]
                for target, (revision, _, counts) in scan(reader).items()]
print(json.dumps({"generation": generation, "rows": rows}, separators=(",", ":")))
