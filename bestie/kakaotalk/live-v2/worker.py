"""Local P2 operations. Model adapters receive only the body via stdin."""
from contextlib import contextmanager
from datetime import datetime, timezone
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "native-v2"))
from core.authority import trusted_capture
from core.repository import Repository
from core.source import NativeSnapshot, SourceError
from core.sync import run

LOCALE = "zh-Hant"
retry = {}


class ApprovedSnapshot(NativeSnapshot):
    def __init__(self, snapshot, config):
        self.expected = (config["expectedChatId"], config["expectedLinkId"])
        super().__init__(snapshot, config["room"], Path(config["sqlcipher"]),
                         Path(config["keyFile"]).read_bytes().rstrip(b"\r\n"))

    @contextmanager
    def open(self):
        with super().open() as reader:
            if reader.identity != self.expected:
                raise SourceError("Room identity does not match approval")
            yield reader


def capture_timestamp(state):
    if not state or state["source_counter"] is None:
        return None
    return datetime.fromtimestamp(state["captured_ns"] / 1_000_000_000, timezone.utc).isoformat(
        timespec="milliseconds")


def capture(root, config):
    start = time.monotonic()
    source = config["capture"]
    with Repository(config["repo"], witness=config.get("witness")) as repo:
        with tempfile.TemporaryDirectory(dir=root, prefix="capture-") as directory:
            snapshot = Path(directory) / "sealed"
            trusted_capture(repo, Path(source["database"]), snapshot, source["generation"])
            captured = time.monotonic()
            with repo.transaction():
                first = repo.state() is None
            native = ApprovedSnapshot(snapshot, source)
            result = run(repo, native, "import" if first else "sync", overlap=source.get("overlap", 100),
                         interval=source.get("reconcileSeconds", 3600))
            with repo.transaction():
                captured_at = capture_timestamp(repo.state())
    return {"captureMs": round((captured-start)*1000), "repositoryMs": round((time.monotonic()-captured)*1000),
            "messagesRead": result["messages_read"], "changes": result["changes"],
            "lastSuccessfulCaptureAt": captured_at}


def translate(config):
    with Repository(config["repo"], witness=config.get("witness")) as repo:
        with repo.transaction():
            rows = repo.db.execute("""SELECT o.id,o.input_version,o.data FROM objects o
                WHERE o.kind='message' AND o.presence='observed' AND NOT EXISTS
                (SELECT 1 FROM translations t WHERE t.message=o.id AND t.locale=?
                 AND t.original_version=o.input_version) ORDER BY o.rowid DESC""", (LOCALE,)).fetchall()
        active = {(row["id"], row["input_version"], LOCALE) for row in rows}
        for key in list(retry):
            if key not in active:
                del retry[key]
        for row in rows:
            body = json.loads(row["data"]).get("body")
            if not isinstance(body, str) or not re.search("[가-힣ㄱ-ㅎㅏ-ㅣ]", body):
                continue
            key = (row["id"], row["input_version"], LOCALE)
            attempts, until = retry.get(key, (0, 0))
            if time.monotonic() < until:
                continue
            started = time.monotonic()
            try:
                translated = subprocess.run(config["translator"], input=body, text=True, capture_output=True,
                                            check=True, timeout=config.get("translationTimeoutSeconds", 30),
                                            env={"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "LANG": "en_US.UTF-8"}).stdout.removesuffix("\n")
                if not translated.strip() or len(translated) > 65536:
                    raise ValueError("Invalid translation response")
            except (OSError, subprocess.SubprocessError, UnicodeError, ValueError):
                retry[key] = (attempts+1, time.monotonic()+min(300, 2**min(attempts, 8)))
                return {"translation": "retry", "translationMs": round((time.monotonic()-started)*1000)}
            with repo.transaction():
                current = repo.db.execute("SELECT input_version FROM objects WHERE id=? AND presence='observed'", (row["id"],)).fetchone()
                existing = repo.db.execute("SELECT 1 FROM translations WHERE message=? AND original_version=? AND locale=?",
                                           key).fetchone()
            if current and current[0] == row["input_version"] and not existing:
                repo.translate(row["id"], LOCALE, row["input_version"], translated)
                return {"translation": "written", "translationMs": round((time.monotonic()-started)*1000)}
            return {"translation": "discarded"}
    return {"translation": "idle"}


def show(value):
    print(json.dumps(value), flush=True)


def main(mode, directory):
    root = Path(directory)
    config = json.loads((root / "settings.json").read_text())
    if mode == "capture":
        with (root / "capture.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            staging = root / "captures"
            staging.mkdir(mode=0o700, exist_ok=True)
            for path in staging.glob("capture-*"):
                if path.is_dir() and not path.is_symlink():
                    shutil.rmtree(path)
            show(capture(staging, config))
        return
    if mode == "watermark":
        with Repository(config["repo"], witness=config.get("witness")) as repo:
            with repo.transaction():
                show({"generation": repo.generation, "end": str(repo.watermark()),
                      "lastSuccessfulCaptureAt": capture_timestamp(repo.state())})
        return
    if mode == "translate":
        with (root / "translation.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            for _ in sys.stdin:
                try:
                    show(translate(config))
                except Exception:
                    show({"translation": "repository-error"})
        return
    if mode not in ("serve", "once"):
        raise ValueError("Unknown worker operation")
    with (root / "service.lock").open("a") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        os.set_inheritable(handle.fileno(), True)
        os.execvp("node", ["node", str(Path(__file__).with_name("service.mjs")), mode, directory, str(handle.fileno())])


if __name__ == "__main__":
    try:
        main(*sys.argv[1:])
    except (OSError, RuntimeError, ValueError, TypeError):
        print("Live worker failed. Check local configuration, source binding and permissions.", file=sys.stderr)
        sys.exit(1)
