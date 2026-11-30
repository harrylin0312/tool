"""Consume an authorized room's NDJSON into a dedicated, loopback demo repository."""
import datetime
import json
import os
from pathlib import Path
import sys
import time

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parent
DEMO_ROOT = Path(os.environ.get("KAKAO_R2A_ROOT", Path.home() / "Library/Application Support/KakaoTalkReaderV2/r2a"))
sys.path.insert(0, str(PROJECT / "native-v2"))
from core.model import native_id, object_id
from core.repository import Repository




def row_for(event, room, room_name=None):
    if not isinstance(event, dict) or event.get("chatId") != room or (
        room_name and event.get("chatName") is not None and event["chatName"] != room_name
    ):
        return None
    if event.get("deleted") is not False or event.get("kind") not in {"text", "reply"}:
        return None
    body = event.get("text")
    if not isinstance(body, str) or not body.strip():
        return None
    for key in ("id", "senderId"):
        if not isinstance(event.get(key), str):
            raise ValueError("IDs must be strings")
    ident, author = native_id(event["id"]), native_id(event["senderId"])
    stamp = datetime.datetime.fromisoformat(event["sentAt"])
    if stamp.tzinfo is None or stamp.microsecond or stamp.timestamp() < 0:
        raise ValueError("Expected seconds with timezone")
    # type=1 is the existing Reader's text presentation, solely for this demo.
    msg = {"id": ident, "author": author, "sent_at": int(stamp.timestamp()), "body": body,
           "type": 1, "demo_source_kind": event["kind"]}
    reply = event.get("replyTo")
    if reply is not None:
        if not isinstance(reply, dict) or not isinstance(reply.get("messageId"), str):
            raise ValueError("Invalid reply identifier")
        msg["reply_target"] = native_id(reply["messageId"])
        if isinstance(reply.get("preview"), str):
            msg["reply_preview"] = reply["preview"]
    name = event.get("senderName")
    return msg, {"id": author, **({"name": name} if isinstance(name, str) else {})}


def main(lane, room):
    if lane not in {"real", "smoke"} or native_id(room) != room:
        raise ValueError("Invalid demo lane or room")
    root = DEMO_ROOT / lane
    if not (root / "demo.marker").is_file() or root.is_symlink():
        raise ValueError("Use the isolated demo repository")
    for line in sys.stdin.buffer:
        arrived = time.time_ns() // 1_000_000
        try:
            rows = row_for(json.loads(line), room, os.environ.get("KAKAO_R2A_ROOM_NAME"))
            if rows is None:
                print(json.dumps({"outcome": "excluded"}), flush=True)
                continue
            msg, author = rows
            with Repository(root / "demo.sqlite") as repo, repo.transaction(write=True):
                uid = object_id(room, "message", msg["id"])
                duplicate = repo.db.execute("SELECT 1 FROM objects WHERE id=?", (uid,)).fetchone()
                if not duplicate:
                    repo.put(room, "author", author, "r2-a-demo", True)
                    repo.put(room, "message", msg, "r2-a-demo", False)
                watermark = str(repo.watermark())
            result = {"outcome": "duplicate" if duplicate else "accepted", "receivedAtMs": arrived,
                      "committedAtMs": time.time_ns() // 1_000_000, "watermark": watermark}
            if not duplicate:
                with (root / "timings.ndjson").open("a") as timing:
                    timing.write(json.dumps({"stage": "accepted", **result}) + "\n")
            print(json.dumps(result), flush=True)
        except (ValueError, TypeError, KeyError, OverflowError):
            print(json.dumps({"outcome": "invalid"}), flush=True)
        except RuntimeError:
            print(json.dumps({"outcome": "failed"}), flush=True)
            return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main(*sys.argv[1:]))
