"""Take a process-scoped workspace lock before starting the publishing CLI."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import sys


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["init", "status", "checkpoint", "delta", "verify", "rebuild", "publish"])
    parser.add_argument("--work", required=True, type=Path)
    args, options = parser.parse_known_args()
    for option in options:
        if option in {"--work", args.command} or option.startswith("--work="):
            parser.error("Specify the workspace and command once")
    script = Path(__file__).resolve().with_name("cli.mjs")
    os.umask(0o077)
    work = args.work.resolve()
    if args.command == "init":
        os.execvp("node", ["node", str(script), args.command, str(work), *options])
    fd = os.open(work / "publisher.lock", os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        raise SystemExit("Publishing workspace is busy")
    config = json.loads((work / "config.json").read_bytes())
    dest_lock = os.open(Path(config["dest"]) / ".publisher.lock", os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    try:
        fcntl.flock(dest_lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        raise SystemExit("Publishing destination is busy")
    # Inherited open descriptions keep both locks until Node exits or is killed.
    for lock in (fd, dest_lock):
        os.set_inheritable(lock, True)
    os.environ["KAKAO_P3_LOCK_FDS"] = f"{fd},{dest_lock}"
    os.execvp("node", ["node", str(script), args.command, str(work), *options])


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError):
        sys.exit("Could not open the isolated publishing workspace")
