"""Read approved P2 source attachments inside the named witness transaction."""
import json
from pathlib import Path
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "native-v2"))
from core.repository import Repository


def select(repo, generation, watermark, approved, source=None, *, artwork=False):
    if len(approved) > 1024 or any(not re.fullmatch(r"message_[a-f0-9]{64}", uid) for uid in approved):
        raise ValueError("Invalid approved media identifiers")
    if not approved:
        return {}
    with repo.transaction():
        if repo.generation != generation or repo.watermark() != watermark:
            return {}
        if source is not None:
            scope = repo.db.execute("SELECT room, link FROM sync_state WHERE singleton=1").fetchone()
            if scope is None or tuple(scope) != (source["room"], source["link"]):
                return {}
        output = dict.fromkeys(approved) if artwork else {}
        for offset in range(0, len(approved), 512):
            page = approved[offset:offset + 512]
            placeholders = ",".join("?" for _ in page)
            rows = repo.db.execute(
                f"""SELECT o.id,s.raw FROM objects o JOIN sources s ON s.id=o.id
                    WHERE o.presence='observed' AND o.kind='message' AND o.id IN ({placeholders})""",
                page,
            )
            for row in rows:
                attachment = json.loads(row["raw"]).get("attachment")
                if isinstance(attachment, str) and len(attachment) <= 131072:
                    try:
                        value = json.loads(attachment)
                    except ValueError:
                        if artwork:
                            continue
                        raise
                    if isinstance(value, dict):
                        output[row["id"]] = value
        return output


if __name__ == "__main__":
    path, witness, generation, end = sys.argv[1:]
    selection = json.load(sys.stdin)
    with Repository(path, witness=witness or None) as repo:
        json.dump(select(repo, generation, int(end), selection["ids"], selection["source"],
                         artwork=selection.get("artwork") is True), sys.stdout)
