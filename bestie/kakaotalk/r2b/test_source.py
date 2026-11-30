import json
from pathlib import Path
import tempfile
import unittest

from source import ContractError, Source

ROOM = {"chatId": "42", "linkId": "43", "kind": "open", "name": "Fixture"}
FIRST = "9007199254740993"
SECOND = "9223372036854775807"


class SourceTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / "journal"
        self.path.touch()
        self.config = dict(format="normalized", generation="test", room=ROOM)
        self.source = Source(self.config, self.path)

    def append(self, *rows):
        with self.path.open("a") as handle:
            for row in rows:
                handle.write(json.dumps(row) + "\n")

    def event(self, event_id, ident=FIRST, kind="message.upsert", **extra):
        body = dict(id=ident, chatId=ROOM["chatId"], messageIndex=None, authorId="10",
                    sentAt=1500000000, body="fixture", type=1, status=0, scope=2, revision=1,
                    subtype=None, contentFlag=None, threadId="11", reply=None)
        body.update(extra)
        return dict(eventId=event_id, chatId="42", linkId="43", kind=kind, id=ident, data=body)

    def call(self, op, **kw):
        return self.source.dispatch(dict(op=op, **kw))

    def test_fixed_snapshot_to_replay_with_threads_and_reply(self):
        thread = dict(eventId="thread", chatId="42", linkId="43", kind="thread.upsert", id="11",
                      data=dict(id="11", lastLogId=FIRST, updatedAt=1500000000, count=1))
        first = self.event("entry")
        self.append(thread, first)
        page = self.call("snapshot", limit=1)
        self.assertEqual(page["threads"][0]["lastLogId"], FIRST)
        reply = self.event("reply", SECOND, reply=dict(targetMessageId=FIRST, preview=None, evidence="parsed"))
        self.append(first, reply, reply)
        continuation = self.call("snapshot", snapshotToken=page["snapshotToken"], pageCursor=page["pageCursor"])
        self.assertEqual([m["id"] for m in continuation["messages"]], [FIRST])
        self.assertEqual(continuation["messages"][0]["threadId"], "11")
        self.assertEqual(continuation["resumeCursor"], page["resumeCursor"])
        resumed = self.call("changes", after=page["resumeCursor"])
        self.assertEqual(resumed["events"][0]["data"]["reply"]["targetMessageId"], FIRST)
        self.assertEqual([e["id"] for e in resumed["events"]], [SECOND])
        self.assertEqual(Source(self.config, self.path).dispatch({"op":"changes", "after":page["resumeCursor"]}), resumed)

    def test_edit_recall_and_bounded_non_authoritative_reconcile(self):
        self.append(self.event("entry"))
        base = self.call("snapshot")["resumeCursor"]
        self.append(self.event("edit", body="edited fixture", revision=2),
                    self.event("recall", kind="message.recall", body=None, revision=3, status=4))
        edit = self.call("changes", after=base, limit=1)
        self.assertEqual(edit["events"][0]["data"]["revision"], 2)
        self.assertTrue(edit["hasMore"])
        recall = self.call("changes", after=edit["nextCursor"])
        self.assertEqual(recall["events"][0]["kind"], "message.recall")
        self.assertEqual(recall["events"][0]["id"], FIRST)
        self.assertEqual(self.call("changes", after=recall["nextCursor"])["events"], [])
        view = self.call("reconcile", fromId=FIRST, throughId=FIRST)
        self.assertIsNone(view["messages"][0]["body"])
        self.assertFalse(view["coverage"]["absenceIsAuthoritative"])
        self.assertEqual(self.call("reconcile", fromId=SECOND)["messages"], [])

    def test_recovery_conflicts_room_and_precision(self):
        self.append(self.event("a"))
        cursor = self.call("snapshot")["resumeCursor"]
        self.path.write_text("")
        with self.assertRaisesRegex(ContractError, "recovery_required"):
            self.call("changes", after=cursor)
        for row, code in [(dict(self.event("b"), linkId="44"), "room_mismatch"),
                          (dict(self.event("c"), id=int(FIRST)), "invalid_id")]:
            self.path.write_text("")
            self.append(row)
            with self.assertRaisesRegex(ContractError, code):
                self.call("snapshot")
        self.path.write_text("")
        self.append(self.event("same"), self.event("same", body="different"))
        with self.assertRaisesRegex(ContractError, "event_conflict"):
            self.call("snapshot")

    def test_page_cursor_is_scoped_to_view_and_reconcile_range(self):
        self.append(self.event("first"), self.event("second", SECOND))
        page = self.call("reconcile", fromId=FIRST, limit=1)
        token = dict(snapshotToken=page["snapshotToken"], pageCursor=page["pageCursor"])
        with self.assertRaisesRegex(ContractError, "recovery_required"):
            self.call("reconcile", **token)
        with self.assertRaisesRegex(ContractError, "recovery_required"):
            self.call("snapshot", **token)
        self.assertEqual(self.call("reconcile", fromId=FIRST, **token)["messages"][0]["id"], SECOND)

    def test_partial_stream_shows_missing_fields_without_fabrication(self):
        self.source = Source(dict(format="stream", generation="demo", room=dict(ROOM, linkId=None)), self.path)
        row = dict(chatId="42", chatName="Fixture", id=FIRST, senderId="10", senderName=None,
                   deleted=False, text="fixture", kind="reply", sentAt="2026-01-01T00:00:00Z",
                   replyTo=dict(messageId="2", preview=None))
        self.append(row, row)
        with self.path.open("a") as handle:
            handle.write('{"incomplete"')
        cap = self.call("describe")["capabilities"]
        self.assertFalse(cap["formalReady"])
        self.assertIn("linkId", cap["missing"])
        view = self.call("snapshot")
        self.assertEqual(len(view["messages"]), 1)
        msg = view["messages"][0]
        for field in ("threadId", "scope", "status", "revision", "type"):
            self.assertIsNone(msg[field])
        self.assertEqual(msg["reply"]["targetMessageId"], "2")


if __name__ == "__main__":
    unittest.main()
