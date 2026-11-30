"""Room-scoped, read-only adapter for an authorized append-only NDJSON export."""
import datetime
import hashlib
import json
import re
import sys
import time
from pathlib import Path

MAX_BYTES = 64 * 1024 * 1024
KINDS = {"message.upsert": "messages", "message.recall": "messages",
         "author.upsert": "authors", "thread.upsert": "threads"}
NATIVE_FIELDS = ("type", "status", "scope", "revision", "subtype", "contentFlag")
GAPS = ("linkId", "messageIndex", *NATIVE_FIELDS, "threadId", "historicalCoverage", "oldCorrections")


class ContractError(Exception):
    """Error codes are safe to emit without any export data."""


def require(condition, code="invalid_input"):
    if not condition:
        raise ContractError(code)


def native_id(value):
    require(isinstance(value, str) and re.fullmatch(r"[1-9][0-9]{0,18}", value)
            and int(value) <= 2**63 - 1, "invalid_id")
    return value


def optional_id(value):
    return native_id(value) if value is not None else None


def nullable_text(value):
    require(value is None or isinstance(value, str))
    return value


def nullable_int(value):
    require(value is None or type(value) is int and -(2**53-1) <= value <= 2**53-1)
    return value


def encode(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode()


def existing_stream(event, room):
    require(event.get("chatId") == room["chatId"] and
            event.get("chatName") in (None, room["name"]), "room_mismatch")
    ident = native_id(event.get("id"))
    author = optional_id(event.get("senderId"))
    require(type(event.get("deleted")) is bool and isinstance(event.get("kind"), str))
    stamp = datetime.datetime.fromisoformat(event["sentAt"])
    require(stamp.tzinfo is not None and not stamp.microsecond and stamp.timestamp() >= 0)
    reply = None
    if event.get("replyTo") is not None:
        source = event["replyTo"]
        reply = {"targetMessageId": native_id(source["messageId"]),
                 "preview": nullable_text(source.get("preview")), "evidence": "parsed"}
    data = dict.fromkeys(("messageIndex", *NATIVE_FIELDS, "threadId"))
    data.update(id=ident, chatId=room["chatId"], authorId=author, sentAt=int(stamp.timestamp()),
                body=None if event["deleted"] else nullable_text(event.get("text")), reply=reply,
                sourceKind=event["kind"], sourceDeleted=event["deleted"])
    result = [{"eventId": "observation:" + hashlib.sha256(encode(data)).hexdigest(),
               "kind": "message.upsert", "id": ident, "data": data}]
    if author is not None:
        author_data = {"id": author, "name": nullable_text(event.get("senderName"))}
        result.insert(0, {"eventId": "author:" + hashlib.sha256(encode(author_data)).hexdigest(),
                          "kind": "author.upsert", "id": author, "data": author_data})
    return result


def normalized(event, room):
    require(event.get("chatId") == room["chatId"] and event.get("linkId") == room["linkId"], "room_mismatch")
    kind, event_id = event.get("kind"), event.get("eventId")
    require(kind in KINDS and isinstance(event_id, str) and 0 < len(event_id) <= 256)
    ident, data = native_id(event.get("id")), event.get("data")
    require(isinstance(data, dict) and data.get("id") == ident)
    if kind.startswith("message."):
        require(data.get("chatId") == room["chatId"], "room_mismatch")
        for field in ("authorId", "messageIndex", "threadId"):
            optional_id(data[field])
        for field in (*NATIVE_FIELDS, "sentAt"):
            nullable_int(data[field])
        require(type(data["sentAt"]) is int and data["sentAt"] >= 0)
        nullable_text(data["body"])
        recall_evidence = nullable_text(data.get("recallEvidence"))
        if kind == "message.recall":
            require(data["body"] is None and (data["status"] is not None or bool(recall_evidence)))
        detail = data["reply"]
        if detail is not None:
            require(isinstance(detail, dict) and detail.get("evidence") in ("parsed", "unparsed", "not_provided"))
            optional_id(detail["targetMessageId"])
            nullable_text(detail["preview"])
            detail = {key: detail[key] for key in ("targetMessageId", "preview", "evidence")}
        fields = ("id", "chatId", "authorId", "messageIndex", "threadId", *NATIVE_FIELDS, "sentAt", "body")
        data = {**{key: data[key] for key in fields}, "reply": detail}
        if recall_evidence is not None:
            data["recallEvidence"] = recall_evidence
    elif kind == "author.upsert":
        data = {"id": ident, "name": nullable_text(data["name"])}
    else:
        optional_id(data["lastLogId"])
        for field in ("updatedAt", "count"):
            nullable_int(data[field])
            require(data[field] is None or data[field] >= 0)
        data = {key: data[key] for key in ("id", "lastLogId", "updatedAt", "count")}
    return [{"eventId": event_id, "kind": kind, "id": ident, "data": data}]


class Source:
    def __init__(self, config, journal):
        self.format = config["format"]
        require(self.format in ("stream", "normalized"))
        self.generation = config["generation"]
        require(isinstance(self.generation, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,64}", self.generation))
        self.room = {key: config["room"][key] for key in ("chatId", "linkId", "kind", "name")}
        native_id(self.room["chatId"])
        optional_id(self.room["linkId"])
        require(self.room["kind"] == "open" and isinstance(self.room["name"], str) and bool(self.room["name"]))
        require(self.format != "normalized" or self.room["linkId"] is not None)
        self.journal = journal

    def view(self):
        with self.journal.open("rb") as handle:
            raw = handle.read(MAX_BYTES + 1)
        require(len(raw) <= MAX_BYTES, "journal_capacity")
        # An append may be in progress. Never accept its partial trailing line.
        lines = raw.split(b"\n")[:-1]
        events, known = [], {}
        digest = hashlib.sha256(encode([self.generation, self.format, self.room])).hexdigest()
        cursors = [digest]
        convert = existing_stream if self.format == "stream" else normalized
        for line in lines:
            event = json.loads(line)
            require(isinstance(event, dict))
            for item in convert(event, self.room):
                key = item["eventId"]
                content = encode(item)
                if key in known:
                    require(known[key] == content, "event_conflict")
                    continue
                known[key] = content
                events.append(item)
                cursors.append(hashlib.sha256(bytes.fromhex(cursors[-1]) + content).hexdigest())
        return events, cursors

    def cursor(self, cursors, value):
        require(isinstance(value, str) and value in cursors, "recovery_required")
        return cursors.index(value)

    def dispatch(self, req):
        op = req["op"]
        require(op in ("describe", "snapshot", "changes", "reconcile"))
        base = {"contractVersion": 1, "generation": self.generation, "room": self.room}
        if op == "describe":
            gaps = list(GAPS if self.format == "stream" else ("historicalCoverage", "sourceChangeCoverage"))
            if self.room["linkId"] and "linkId" in gaps:
                gaps.remove("linkId")
            return {**base, "capabilities": {"roomBinding": bool(self.room["linkId"]),
                    "replay": "retained-journal", "scope": "not_provided" if self.format == "stream" else "as_supplied",
                    "threads": "not_provided" if self.format == "stream" else "as_supplied",
                    "snapshot": "observed-only", "corrections": "as_supplied" if self.format == "normalized" else "new-id-only-upstream",
                    "reconcile": "observed-only", "formalReady": False, "missing": gaps}}
        limit = req.get("limit", 100)
        require(type(limit) is int and 1 <= limit <= 500)
        events, cursors = self.view()
        if op == "changes":
            start = self.cursor(cursors, req.get("after"))
            wait = req.get("waitSeconds", 0)
            require(type(wait) in (int, float) and 0 <= wait <= 5)
            deadline = time.monotonic() + wait
            while start == len(events) and time.monotonic() < deadline:
                time.sleep(min(0.1, max(0, deadline - time.monotonic())))
                events, cursors = self.view()
                start = self.cursor(cursors, req["after"])
            end = min(start + limit, len(events))
            return {**base, "after": req["after"], "nextCursor": cursors[end],
                    "hasMore": end < len(events), "events": events[start:end]}
        token = req.get("snapshotToken")
        page = req.get("pageCursor")
        require((token is None) == (page is None))
        end = len(events) if token is None else self.cursor(cursors, token)
        offset = 0
        if page is not None:
            require(isinstance(page, str) and re.fullmatch(r"[a-f0-9]{64}:[0-9]{1,9}", page))
            page_token, start = page.split(":")
            offset = int(start)
        tables = {key: {} for key in ("authors", "threads", "messages")}
        for event in events[:end]:
            tables[KINDS[event["kind"]]][event["id"]] = event["data"]
        bounds = (None, None)
        if op == "reconcile":
            bounds = tuple(optional_id(req.get(field)) for field in ("fromId", "throughId"))
            low, high = bounds
            require(not (low and high and int(low) > int(high)))
            tables["messages"] = {key: row for key, row in tables["messages"].items()
                                  if (not low or int(key) >= int(low)) and (not high or int(key) <= int(high))}
        flat = [(section, row) for section, rows in tables.items()
                for _, row in sorted(rows.items(), key=lambda pair: int(pair[0]))]
        anchor = cursors[end]
        # Bind the continuation to both the fixed view and the operation/range.
        page_context = hashlib.sha256(encode([anchor, op, bounds])).hexdigest()
        if page is not None:
            require(page_token == page_context, "recovery_required")
        require(0 <= offset <= len(flat))
        result = {key: [] for key in tables}
        for section, row in flat[offset:offset + limit]:
            result[section].append(row)
        has_more = offset + limit < len(flat)
        return {**base, **result, "snapshotToken": anchor, "resumeCursor": anchor,
                "pageCursor": f"{page_context}:{offset + limit}" if has_more else None,
                "hasMore": has_more, "coverage": {"kind": "observed-only",
                    "fromId": bounds[0], "throughId": bounds[1], "absenceIsAuthoritative": False}}


def main():
    try:
        config = json.loads(Path(sys.argv[1]).read_text())
        source = Source(config, Path(sys.argv[2]))
    except (ContractError, OSError, KeyError, IndexError, ValueError, TypeError):
        print("invalid_source_configuration", file=sys.stderr)
        return 2
    for line in sys.stdin:
        try:
            req = json.loads(line)
            require(isinstance(req, dict))
            result = source.dispatch(req)
        except ContractError as error:
            result = {"error": str(error)}
        except (KeyError, TypeError, ValueError, OSError, AttributeError, OverflowError):
            result = {"error": "invalid_input_or_export"}
        print(json.dumps(result, ensure_ascii=True), flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
