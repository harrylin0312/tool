"""One bounded KakaoTalk relaunch attempt per sustained outage in a GUI login."""
import json
import os
from pathlib import Path
import subprocess
import sys
import time

APP = Path("/Applications/KakaoTalk.app")
ABSENT_SECONDS = 60
REARM_SECONDS = 300


def tick(state, now, running):
    if running:
        since = state.get("running_since", now)
        ready = {"running_since": since}
        if state.get("attempted") and now - since < REARM_SECONDS:
            ready["attempted"] = True
        return ready, False
    since = state.get("missing_since", now)
    attempted = state.get("attempted", False)
    launch = not attempted and now - since >= ABSENT_SECONDS
    return {"missing_since": since, "attempted": attempted or launch}, launch


def running():
    result = subprocess.run(
        ["/usr/bin/pgrep", "-U", str(os.getuid()), "-x", "KakaoTalk"],
        check=False, stdout=subprocess.DEVNULL, timeout=5,
    )
    if result.returncode not in (0, 1):
        raise RuntimeError("Cannot determine KakaoTalk process state")
    return result.returncode == 0


def main(state_file):
    if not APP.is_dir():
        return
    try:
        state = json.loads(state_file.read_text())
    except FileNotFoundError:
        state = {}
    state, launch = tick(state, time.time(), running())
    # Persist the attempt first so a failed open or a restart cannot loop.
    temporary = state_file.with_suffix(".tmp")
    temporary.write_text(json.dumps(state))
    temporary.replace(state_file)
    if launch and not running():
        result = subprocess.run(
            ["/usr/bin/open", "-g", "-a", str(APP)], check=False, timeout=15,
        )
        print(f"KakaoTalk relaunch requested (exit {result.returncode})", flush=True)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
