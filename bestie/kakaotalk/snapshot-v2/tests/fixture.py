"""Build an isolated synthetic P2 repository through the approved API."""
import hashlib
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "native-v2"))
from core.model import object_id
from core.repository import Repository

BIG = "9223372036854775807"


def main(path, stage, count):
    with Repository(path, initialize=(stage == "initial")) as repo:
        uid = object_id("10", "message", BIG)
        with repo.transaction(write=True):
            if stage == "initial":
                # Synthetic high event sequence exercises the wire adapter before JS parses JSON.
                repo.db.execute("INSERT INTO sqlite_sequence(name,seq) VALUES('events',9007199254740993)")
                repo.put("10", "author", {"id": "42", "name": "測試作者"}, "fixture", True)
                repo.put("10", "thread", {"id": "44", "count": 1}, "fixture", True)
                repo.put("10", "message", {"id": "1", "body": "reference"}, "fixture", True)
                repo.put("10", "message", {"id": BIG, "body": "原文 A", "author": "42",
                         "thread": "44", "reply_target": "1", "reply_preview": "reference",
                         "attachment": "NEVER-RELEASE-FIXTURE-ATTACHMENT"}, "fixture", True)
            elif stage == "media":
                parts = "credential=synthetic&expires=1900000000&signature=synthetic"
                repo.save_state("10", "20", "fixture", 1, "84", 0, None)
                repo.put("10", "message", {"id": "84", "type": 2, "body": "",
                         "author": "42", "sent_at": 1795840000,
                         "attachment": json.dumps({"url": "https://talk.kakaocdn.net/fixture?" + parts})},
                         "fixture", False)
                repo.put("10", "message", {"id": "85", "type": 3, "body": "",
                         "author": "42", "sent_at": 1795840001,
                         "attachment": json.dumps({"url": "https://talk.kakaocdn.net/video?" + parts})},
                         "fixture", False)
            elif stage != "P5T":
                repo.put("10", "message", {"id": BIG, "body": f"原文 {stage}", "author": "42",
                         "thread": "44", "reply_target": "1", "reply_preview": "older quote"}, "fixture", False)
            for i in range(count):
                body = "合成記錄及其一般文字內容 " + hashlib.sha256(str(i).encode()).hexdigest()
                repo.put("10", "message", {"id": str(100+i), "body": body, "author": "42",
                         "sent_at": 1795840000 + i}, "fixture", stage == "initial")
        if stage == "initial":
            repo.translate(uid, "zh-Hant", 1, "初版譯文")
            repo.preserve_legacy("private-source", "old-1", "legacy-html", {"raw": "NEVER-RELEASE-FIXTURE-EVIDENCE"})
            repo.publish_legacy("private-source", "old-1", body="歷史", author="測試",
                                timestamp=None, precision="unknown", confidence="reviewed", reviewed=True)
        if stage in ("B", "P5"):
            repo.translate(uid, "zh-Hant", 2, "新版譯文")
        if stage == "P5T":
            version = repo.db.execute("SELECT input_version FROM objects WHERE id=?", (uid,)).fetchone()[0]
            repo.translate(uid, "zh-Hant", version, "只改譯文")
        if stage == "B":
            repo.map_legacy("private-source", "old-1", uid)


if __name__ == "__main__":
    main(Path(sys.argv[1]), sys.argv[2], int(sys.argv[3]))
