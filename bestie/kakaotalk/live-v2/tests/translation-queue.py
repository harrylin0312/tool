from contextlib import closing
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from worker import Repository, translate


class TranslationQueue(unittest.TestCase):
    def test_resume_priority_pause_and_version(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            repo_path = root / "repo.sqlite"
            cfg = {"repo": repo_path, "translator": ["local-test-translator"]}

            def message(repo, native, time, text, kind=1, status=0):
                return repo.put("10", "message", {"id": str(native), "sent_at": time, "body": text,
                                                 "type": kind, "status": status}, "fixture", True)

            with Repository(repo_path, initialize=True) as repo:
                with repo.transaction(write=True):
                    # Deliberately insert the oldest last. Sent time must control priority.
                    message(repo, 2, 20, "최신")
                    message(repo, 4, 40, "회수")
                    message(repo, 5, 50, json.dumps({"feedType": 14, "hidden": True, "logId": 4}), 0, 5)
                    message(repo, 1, 10, "예전")
                    message(repo, 6, 60, "ㅋㅋㅠㅠ")
                    message(repo, 7, 70, "🇰🇷 ㄱㄱ")
                with repo.transaction():
                    ids = dict(repo.db.execute("SELECT native_id,id FROM objects WHERE kind='message'"))
            retry_path = root / "retry.sqlite"
            attempted = []

            def fail(command, **kwargs):
                attempted.append(kwargs["input"])
                raise subprocess.CalledProcessError(1, command)

            with closing(sqlite3.connect(retry_path)) as retry:
                retry.execute("CREATE TABLE translation_retry (message,input_version,attempts,due,PRIMARY KEY(message,input_version))")
                with patch("worker.subprocess.run", fail):
                    result = translate(root, cfg, retry)
                self.assertEqual(result["translation"], "retry")
                self.assertEqual(result["remaining"], 2)
                self.assertEqual(attempted, ["최신"])
            (root / "translation.pause").touch()

            def succeed(command, **kwargs):
                attempted.append(kwargs["input"])
                return subprocess.CompletedProcess(command, 0, "譯文\n")

            with closing(sqlite3.connect(retry_path)) as retry, patch("worker.subprocess.run", succeed):
                self.assertEqual(translate(root, cfg, retry)["translation"], "paused")
                (root / "translation.pause").unlink()
                retry.execute("UPDATE translation_retry SET due=9999999999")
                retry.commit()
                self.assertEqual(translate(root, cfg, retry)["translation"], "written")
                self.assertEqual(attempted, ["최신", "예전"])
                self.assertEqual(translate(root, cfg, retry)["translation"], "deferred")
                retry.execute("UPDATE translation_retry SET due=0")
                retry.commit()

                def changed(command, **kwargs):
                    with Repository(repo_path) as writer:
                        with writer.transaction(write=True):
                            message(writer, 2, 20, "편집본")
                    return succeed(command, **kwargs)

                with patch("worker.subprocess.run", changed):
                    self.assertEqual(translate(root, cfg, retry)["translation"], "discarded")
                with Repository(repo_path) as repo:
                    with repo.transaction():
                        self.assertIsNone(repo.db.execute(
                            "SELECT text FROM translations WHERE message=?", (ids["2"],)).fetchone())
                        version = repo.db.execute("SELECT input_version FROM objects WHERE id=?", (ids["2"],)).fetchone()[0]
                    repo.translate(ids["2"], "zh-TW", version, "人工譯文")
                self.assertEqual(translate(root, cfg, retry), {"translation": "idle", "remaining": 0})


    def test_history_gets_a_turn_after_restart(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            repo_path = root / "repo.sqlite"
            retry_path = root / "retry.sqlite"
            cfg = {"repo": repo_path, "translator": ["local-test-translator"]}
            with Repository(repo_path, initialize=True) as repo:
                with repo.transaction(write=True):
                    for native in range(1, 12):
                        repo.put("10", "message", {"id": str(native), "sent_at": native, "body": f"번역 {native}",
                                                  "type": 1}, "fixture", True)
            def succeed(command, **kwargs):
                return subprocess.CompletedProcess(command, 0, kwargs["input"])
            with closing(sqlite3.connect(retry_path)) as retry, patch("worker.subprocess.run", succeed):
                retry.execute("CREATE TABLE translation_retry (message,input_version,attempts,due,PRIMARY KEY(message,input_version))")
                for _ in range(8):
                    self.assertEqual(translate(root, cfg, retry)["translation"], "written")
            with closing(sqlite3.connect(retry_path)) as retry, patch("worker.subprocess.run", succeed):
                self.assertEqual(translate(root, cfg, retry)["translation"], "written")
            with Repository(repo_path) as repo:
                with repo.transaction():
                    translated = {row[0] for row in repo.db.execute("SELECT text FROM translations")}
            self.assertEqual(translated, {"번역 1", *(f"번역 {n}" for n in range(4, 12))})


if __name__ == "__main__":
    unittest.main()
