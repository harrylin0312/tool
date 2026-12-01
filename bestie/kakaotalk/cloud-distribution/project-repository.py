"""Stage one witnessed P2 snapshot for a secondary publisher; no capture or translation."""
import argparse
from contextlib import closing
import json
import os
from pathlib import Path
import shutil
import sqlite3
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "native-v2"))
from core.repository import database_point, safe_path
from core.witness import Witness


def project(source, witness, destination):
    source, witness, destination = map(Path, (source, witness, destination))
    source = safe_path(source)
    if not source.is_file() or not witness.is_file() or not destination.parent.is_dir():
        raise ValueError("Existing source, witness and private destination parent required")
    if destination.exists() or destination.is_symlink() or destination.parent.stat().st_mode & 0o077:
        raise ValueError("Expected an unused destination in a private directory")
    temporary = Path(tempfile.mkdtemp(prefix=".projection-", dir=destination.parent))
    try:
        point = Witness(witness).read()
        if not point or point["pending"] is not None:
            raise ValueError("Producer witness is not committed")
        snapshot = temporary / "repository.sqlite"
        with (
            closing(sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True, timeout=2)) as producer,
            closing(sqlite3.connect(snapshot)) as replica,
        ):
            producer.execute("PRAGMA query_only=ON")
            producer.backup(replica, pages=64, sleep=0.05)
            replica.row_factory = sqlite3.Row
            if database_point(replica) != point["committed"] or Witness(witness).read() != point:
                raise ValueError("Producer advanced during export; retry")
            if replica.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                raise ValueError("Projection integrity check failed")
        Witness(temporary / "repository.witness").write(point)
        point = point["committed"]
        os.rename(temporary, destination)
        return {"generation": point["generation"], "end": str(point["seq"]), "readOnlySource": True}
    finally:
        if temporary.exists():
            shutil.rmtree(temporary)


if __name__ == "__main__":
    os.umask(0o077)
    arguments = argparse.ArgumentParser(description=__doc__)
    for name in ("source", "witness", "destination"):
        arguments.add_argument(name)
    options = arguments.parse_args()
    print(json.dumps(project(options.source, options.witness, options.destination)))
