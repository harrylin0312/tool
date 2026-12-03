"""Read-only normalization for a verified native snapshot's reaction metadata."""

import hashlib
import json
import re

CODE = re.compile(r"[0-9]{7}_[0-9]{3}")


def scan(reader):
    """Return paired room reactions, preserving explicit empty lists and revisions."""
    rows = reader.db.query(f"""
        SELECT CAST(m.logId AS TEXT) AS target, CAST(m.revision AS TEXT) AS revision, m.content
        FROM NTChatLogMeta m JOIN NTChatMessage t ON t.chatId=m.chatId AND t.logId=m.logId
        WHERE m.type=2 AND m.chatId={reader.room} AND (m.linkId={reader.link} OR m.linkId IS NULL OR m.linkId=0)
        ORDER BY m.logId
    """)
    results = {}
    for row in rows:
        target, revision = row["target"], row["revision"]
        if target in results or not target.isdecimal() or not revision.isdecimal():
            raise ValueError("Ambiguous reaction source identity")
        parsed = json.loads(row["content"])
        if not isinstance(parsed, dict) or not isinstance(parsed.get("rx"), list):
            raise ValueError("Missing reaction list")
        counts = {}
        for reaction in parsed["rx"]:
            code, count = reaction.get("o"), reaction.get("c")
            if not isinstance(code, str) or not CODE.fullmatch(code) or type(count) is not int or not 0 < count <= 2**31-1:
                raise ValueError("Invalid reaction entry")
            if code in counts:
                raise ValueError("Duplicate reaction code")
            counts[code] = count
        values = tuple(sorted(counts.items()))
        digest = hashlib.sha256(json.dumps(values, separators=(",", ":")).encode()).hexdigest()
        results[target] = (int(revision), digest, values)
    return results


def advance(previous, current, visible):
    """Return a restartable checkpoint and deltas after applying valid evidence."""
    checkpoint = {target: prior for target, prior in previous.items() if target in visible}
    updates = {}
    for target, observation in current.items():
        if target not in visible:
            continue
        revision, digest, values = observation
        old = checkpoint.get(target)
        if old and (revision < old[0] or (revision == old[0] and digest != old[1])):
            continue
        checkpoint[target] = observation
        if old and digest == old[1]:
            continue
        if values or old:
            updates[target] = (revision, values)
    return checkpoint, updates
