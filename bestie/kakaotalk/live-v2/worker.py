"""Local P2 operations. Model adapters receive only the body via stdin."""
from contextlib import closing, contextmanager
from datetime import datetime, timezone
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
import unicodedata

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "native-v2"))
from core.authority import trusted_capture
from core.model import object_id
from core.repository import Repository
from core.source import NativeSnapshot, SourceError
from core.sync import run
from core.witness import WitnessBusy, WitnessError

LOCALE = "zh-Hant"
HANGUL = re.compile("[가-힣]")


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


def observe_reactions(native, generation, output):
    attempt = output.with_suffix(".attempt")
    now = time.time()
    try:
        if 0 <= now - attempt.stat().st_mtime < 30:
            return
    except FileNotFoundError:
        pass
    attempt.touch(mode=0o600)
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "media-v2"))
    from reactions import scan
    with native.open() as reader:
        rows = [[object_id(reader.room, "message", target), str(revision), counts]
                for target, (revision, _, counts) in scan(reader).items()]
        reader.verify()
    payload = json.dumps({"generation": generation, "rows": rows}, separators=(",", ":"))
    if len(payload) > 2 * 1024 * 1024:
        raise ValueError("Reaction observation exceeds local limit")
    with tempfile.TemporaryDirectory(dir=output.parent, prefix=".reaction-") as staging:
        temporary = Path(staging) / "observation"
        with temporary.open("x") as handle:
            os.fchmod(handle.fileno(), 0o600)
            handle.write(payload)
        temporary.replace(output)


def capture(root, config, reaction_output=None):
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
                generation = repo.generation
            if reaction_output is not None:
                try:
                    observe_reactions(native, generation, reaction_output)
                except (OSError, RuntimeError, ValueError, TypeError, AttributeError, ImportError) as error:
                    print("Reaction observation skipped: " + type(error).__name__, file=sys.stderr)
    return {"captureMs": round((captured-start)*1000), "repositoryMs": round((time.monotonic()-captured)*1000),
            "messagesRead": result["messages_read"], "changes": result["changes"],
            "lastSuccessfulCaptureAt": captured_at}


def pending_translations(repo, message=None):
    recalls = set()
    for native, body in repo.db.execute("""SELECT native_id,json_extract(data,'$.body') FROM objects
            WHERE kind='message' AND CAST(json_extract(data,'$.type') AS TEXT)='0' AND CAST(json_extract(data,'$.status') AS TEXT)='5'"""):
        if not isinstance(body, str):
            continue
        try:
            feed = json.loads(body)
        except ValueError:
            continue
        if not isinstance(feed, dict):
            continue
        target = feed.get("logId")
        if (feed.get("feedType") == 14 and feed.get("hidden") is True and type(target) is int
                and 0 < target < int(native)):
            recalls.add(str(target))
    query = """SELECT o.id,o.input_version,o.native_id,json_extract(o.data,'$.body') AS body
        FROM objects o WHERE o.kind='message' AND o.presence='observed' AND CAST(json_extract(o.data,'$.type') AS TEXT) IN ('1','26','16410')
        AND NOT EXISTS (SELECT 1 FROM translations t WHERE t.message=o.id AND t.locale IN (?, 'zh-TW')
                        AND t.original_version=o.input_version)"""
    if message is None:
        rows = repo.db.execute(query + " ORDER BY CAST(json_extract(o.data,'$.sent_at') AS INTEGER) DESC,o.rowid DESC", (LOCALE,))
    else:
        rows = repo.db.execute(query + " AND o.id=?", (LOCALE, message))
    return [row for row in rows if str(row["native_id"]) not in recalls
            and isinstance(row["body"], str) and HANGUL.search(unicodedata.normalize("NFC", row["body"]))]


def translate(root, config, retry):
    with Repository(config["repo"], witness=config.get("witness")) as repo:
        with repo.transaction():
            pending = pending_translations(repo)
        active = {(row["id"], row["input_version"]) for row in pending}
        failures = {(uid, version): (attempts, due) for uid, version, attempts, due in retry.execute(
            "SELECT message,input_version,attempts,due FROM translation_retry")}
        for key in failures.keys() - active:
            retry.execute("DELETE FROM translation_retry WHERE message=? AND input_version=?", key)
        retry.commit()
        if (root / "translation.pause").exists():
            return {"translation": "paused", "remaining": len(pending)}
        now = time.time()
        ready = [row for row in pending if failures.get((row["id"], row["input_version"]), (0, 0))[1] <= now]
        if ready:
            retry.execute("CREATE TABLE IF NOT EXISTS translation_scheduler (id INTEGER PRIMARY KEY, recent_streak INTEGER NOT NULL)")
            previous = retry.execute("SELECT recent_streak FROM translation_scheduler WHERE id=1").fetchone()
            streak = previous[0] if previous else 0
            use_history = streak >= 8 and len(ready) > 1
            row = ready[-1] if use_history else ready[0]
            key = (row["id"], row["input_version"])
            attempts, _ = failures.get(key, (0, 0))
            started = time.monotonic()
            try:
                translated = subprocess.run(config["translator"], input=row["body"], text=True, capture_output=True,
                                            check=True, timeout=config.get("translationTimeoutSeconds", 30),
                                            env={"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "LANG": "en_US.UTF-8"}).stdout.removesuffix("\n")
                if not translated.strip() or len(translated) > 65536:
                    raise ValueError("Invalid translation response")
            except (OSError, subprocess.SubprocessError, UnicodeError, ValueError):
                retry.execute("INSERT OR REPLACE INTO translation_retry VALUES (?,?,?,?)",
                              (*key, attempts+1, time.time()+min(300, 2**min(attempts, 8))))
                retry.commit()
                return {"translation": "retry", "remaining": len(pending),
                        "translationMs": round((time.monotonic()-started)*1000)}
            if (root / "translation.pause").exists():
                return {"translation": "paused", "remaining": len(pending)}
            with repo.transaction():
                candidate = pending_translations(repo, row["id"])
                if not candidate or candidate[0]["input_version"] != row["input_version"]:
                    return {"translation": "discarded", "remaining": len(pending_translations(repo))}
            # Repository.translate independently rejects a changed input version.
            repo.translate(row["id"], LOCALE, row["input_version"], translated)
            retry.execute("DELETE FROM translation_retry WHERE message=? AND input_version=?", key)
            retry.execute("INSERT OR REPLACE INTO translation_scheduler VALUES (1,?)", (0 if use_history else min(8, streak+1),))
            retry.commit()
            return {"translation": "written", "remaining": len(pending)-1,
                    "translationMs": round((time.monotonic()-started)*1000)}
    return {"translation": "deferred" if pending else "idle", "remaining": len(pending)}


def show(value):
    print(json.dumps(value), flush=True)


def media_policy_point(repo, dataset, digest):
    """Witness a local approval change without creating a source object."""
    if not re.fullmatch(r"[a-f0-9]{32}", dataset) or not re.fullmatch(r"[a-f0-9]{64}", digest):
        raise ValueError("Invalid media policy identity")

    def read():
        return repo.db.execute("""SELECT seq, version, json_extract(change,'$.fingerprint') AS fingerprint
            FROM events WHERE generation=? AND object_id=? AND kind='media.policy.changed'
            ORDER BY seq DESC LIMIT 1""", (repo.generation, dataset)).fetchone()

    with repo.transaction():
        event = read()
        if event and event["fingerprint"] == digest:
            return {"generation": repo.generation, "end": str(event["seq"])}
    # Re-read under the same write lock used by capture and translation.
    with repo.transaction(write=True):
        event = read()
        if not event or event["fingerprint"] != digest:
            repo.emit("media.policy.changed", dataset, event["version"] + 1 if event else 1,
                      {"fingerprint": digest})
            event = read()
        return {"generation": repo.generation, "end": str(event["seq"])}


def main(mode, directory, previous_generation=None, previous_end=None):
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
            reaction_output = root / "reaction-observation.json" if config.get("observeReactions") is True else None
            show(capture(staging, config, reaction_output))
        return
    if mode == "media-policy":
        if config.get("managedMediaPolicy") is not True or config.get("mediaReferences") is not True:
            raise ValueError("Managed media policy is disabled")
        with Repository(config["repo"], witness=config.get("witness")) as repo:
            show(media_policy_point(repo, previous_generation or "", previous_end or ""))
        return
    if mode in ("watermark", "check-write"):
        try:
            with Repository(config["repo"], witness=config.get("witness")) as repo:
                with repo.transaction(write=mode == "check-write"):
                    result = {"repository": "ready", "generation": repo.generation,
                              "end": str(repo.watermark()), "lastSuccessfulCaptureAt": capture_timestamp(repo.state())}
                    if (previous_generation == repo.generation and previous_end is not None
                            and 0 <= int(previous_end) < int(result["end"])):
                        # Unknown kinds, missing source records, and recent translations all take
                        # the normal publication window.
                        threshold = int(time.time()) - 900
                        urgent = repo.db.execute("""SELECT 1 FROM events e
                            LEFT JOIN objects o ON o.id=json_extract(e.change,'$.message_id')
                            WHERE e.generation=? AND e.seq>?
                            AND (e.kind!='translation.completed' OR
                                 coalesce(CAST(json_extract(o.data,'$.sent_at') AS INTEGER),0)=0 OR
                                 CAST(json_extract(o.data,'$.sent_at') AS INTEGER)>=?)
                            LIMIT 1""", (repo.generation, int(previous_end), threshold)).fetchone()
                        result["historicalOnly"] = urgent is None
            show(result)
        except WitnessBusy:
            show({"repository": "busy"})
        except WitnessError:
            show({"repository": "witness-blocked"})
        except sqlite3.Error as error:
            code = (getattr(error, "sqlite_errorcode", 0) or 0) & 255
            show({"repository": "busy" if code in (sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED)
                  else "sqlite-error"})
        return
    if mode == "translate":
        with (root / "translation.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            os.umask(0o077)
            with closing(sqlite3.connect(root / "translation-retry.sqlite")) as retry:
                retry.execute("""CREATE TABLE IF NOT EXISTS translation_retry (
                    message TEXT, input_version INTEGER, attempts INTEGER NOT NULL, due REAL NOT NULL,
                    PRIMARY KEY(message,input_version))""")
                for _ in sys.stdin:
                    try:
                        show(translate(root, config, retry))
                    except Exception as error:
                        retry.rollback()
                        show({"translation": "repository-error", "failureClass": type(error).__name__})
        return
    if mode == "backup-auto":
        with (root / "backup.lock").open("a") as handle:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
            os.set_inheritable(handle.fileno(), True)
            os.execvp("node", ["node", str(Path(__file__).with_name("backup-auto.mjs")), directory,
                               str(handle.fileno())])
    if mode not in ("serve", "once"):
        raise ValueError("Unknown worker operation")
    with (root / "service.lock").open("a") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        os.set_inheritable(handle.fileno(), True)
        os.execvp("node", ["node", str(Path(__file__).with_name("service.mjs")), mode, directory, str(handle.fileno())])


if __name__ == "__main__":
    try:
        main(*sys.argv[1:])
    except WitnessBusy:
        print("Repository busy.", file=sys.stderr)
        sys.exit(22)
    except WitnessError:
        print("Repository witness requires recovery.", file=sys.stderr)
        sys.exit(21)
    except sqlite3.Error as error:
        code = getattr(error, "sqlite_errorcode", 0) or 0
        busy = (code & 0xff) in (sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED)
        print("Repository busy." if busy else "Repository SQLite operation failed.", file=sys.stderr)
        sys.exit(22 if busy else 23)
    except (OSError, RuntimeError, ValueError, TypeError):
        print("Live worker failed. Check local configuration, source binding and permissions.", file=sys.stderr)
        sys.exit(1)
