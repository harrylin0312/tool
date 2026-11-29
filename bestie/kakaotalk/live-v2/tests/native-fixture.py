"""SQLCipher fixture only. Creates the approved room and a decoy room."""
import os
from pathlib import Path
import subprocess
import sys

sys.path[:0] = [str(Path(__file__).resolve().parents[2] / "native-v2" / name) for name in ("", "tests")]
from test_core import SCHEMA, INSERT
from core.authority import bind
from core.repository import Repository

root, stage = Path(sys.argv[1]), sys.argv[2]
source = root / "native.sqlite"
sql = "PRAGMA key='synthetic-source-key'; PRAGMA cipher_compatibility=3;\n"
if stage == "init":
    sql += SCHEMA
    rows = [(10, 1, "fixture initial"), (11, 1, "fixture decoy")]
elif stage.isdecimal():
    rows = [(10, int(stage), "안녕하세요 fixture " + stage)]
else:
    raise ValueError("Invalid synthetic stage")
for room, ident, body in rows:
    sql += (INSERT.replace("?", "{}", 14).format(room, ident, ident, 42, 1795840000 + ident,
            "'" + body + "'", "NULL", 0, 1, 0, 1, 0, 0, 0)) + ";\n"
subprocess.run([os.environ["KAKAO_TEST_SQLCIPHER_CLI"], "-batch", "-bail", str(source)],
               input=sql, text=True, check=True, capture_output=True)
if stage == "init":
    (root / "source.key").write_text("synthetic-source-key")
    with Repository(root / "repo.sqlite", initialize=True) as repo:
        bind(repo, source, "synthetic")
