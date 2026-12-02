"""Stage one witnessed P2 snapshot for a secondary publisher; no capture or translation."""
import argparse
from contextlib import closing
import hashlib
import json
import re
import os
from pathlib import Path
import shutil
import sqlite3
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "native-v2"))
from core.repository import database_point, safe_path
from core.witness import Witness


def project(source, witness, destination, dataset=None):
    source, witness, destination = map(Path, (source, witness, destination))
    source = safe_path(source)
    if not source.is_file() or not witness.is_file() or not destination.parent.is_dir():
        raise ValueError("Existing source, witness and private destination parent required")
    if destination.exists() or destination.is_symlink() or destination.parent.stat().st_mode & 0o077:
        raise ValueError("Expected an unused destination in a private directory")
    temporary = Path(tempfile.mkdtemp(prefix=".projection-", dir=destination.parent))
    try:
        control = Witness(witness)
        snapshot = temporary / "repository.sqlite"
        with (
            closing(sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True, timeout=2)) as producer,
            closing(sqlite3.connect(snapshot)) as replica,
        ):
            producer.execute("PRAGMA query_only=ON")
            with control.locked():
                point = control.read()
                if not point or point["pending"] is not None:
                    raise ValueError("Producer witness is not committed")
                producer.backup(replica)
                replica.row_factory = sqlite3.Row
                if database_point(replica) != point["committed"]:
                    raise ValueError("Producer snapshot does not match its witness")
            if dataset is not None:
                if not re.fullmatch(r"[a-f0-9]{32}", dataset):
                    raise ValueError("Invalid UAT dataset")
                original = point["committed"]["generation"]
                projected = hashlib.sha256(
                    f"kakao-uat-projection-v1:{dataset}:{original}".encode()
                ).hexdigest()[:32]
                if replica.execute("SELECT 1 FROM events WHERE generation=? LIMIT 1", (projected,)).fetchone():
                    raise ValueError("Projection generation already exists in source")
                tail_query = "SELECT chain FROM events WHERE generation=? ORDER BY seq DESC LIMIT 1"
                original_tail = replica.execute(tail_query, (original,)).fetchone()
                with replica:
                    replica.execute("UPDATE events SET generation=? WHERE generation=?", (projected, original))
                    replica.execute("UPDATE metadata SET value=? WHERE key='generation'", (projected,))
                committed = database_point(replica)
                projected_tail = replica.execute(tail_query, (projected,)).fetchone()
                if (projected_tail != original_tail or committed != {
                    **point["committed"], "generation": projected, "tail": committed["tail"]
                }):
                    raise ValueError("Projection modified the event watermark or witness chain")
                point = {**point, "committed": committed}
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
    arguments.add_argument("--dataset")
    options = arguments.parse_args()
    print(json.dumps(project(options.source, options.witness, options.destination, options.dataset)))
