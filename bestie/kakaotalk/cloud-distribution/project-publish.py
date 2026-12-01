"""Start the secondary publisher under the same lock as the UAT Live service."""
import fcntl
import os
from pathlib import Path
import sys

if len(sys.argv) != 5:
    raise SystemExit("Usage: project-publish.py UAT_STATE SOURCE_REPO SOURCE_WITNESS PRODUCER_TRUST")
os.umask(0o077)
with (Path(sys.argv[1]) / "service.lock").open("a") as lock:
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    os.set_inheritable(lock.fileno(), True)
    script = Path(__file__).with_suffix(".mjs")
    os.execvp("node", ["node", str(script), *sys.argv[1:], str(lock.fileno())])
