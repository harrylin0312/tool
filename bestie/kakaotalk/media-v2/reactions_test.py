import unittest

from reactions import advance, scan


def reconcile(previous, current, visible):
    return advance(previous, current, visible)[1]


class FakeDB:
    def __init__(self, rows):
        self.rows = rows

    def query(self, _):
        return self.rows


class Snapshot:
    room = "10"
    link = "20"

    def __init__(self, rows):
        self.db = FakeDB(rows)


def observe(payload, revision):
    return scan(Snapshot([{"target": "12", "revision": str(revision), "content": payload}]))


class ReactionTest(unittest.TestCase):
    def test_update_existing_message_and_clear(self):
        add = observe('{"rx":[{"o":"1200509_029","c":1}]}', 1)
        change = observe('{"rx":[{"o":"1200509_001","c":3}]}', 2)
        clear = observe('{"rx":[]}', 3)
        self.assertEqual(reconcile({}, add, {"12"}), {"12": (1, (("1200509_029", 1),))})
        self.assertEqual(reconcile(add, change, {"12"}), {"12": (2, (("1200509_001", 3),))})
        self.assertEqual(reconcile(change, clear, {"12"}), {"12": (3, ())})
        self.assertEqual(reconcile(clear, clear, {"12"}), {})
        self.assertEqual(reconcile(change, {}, {"12"}), {})
        self.assertEqual(reconcile(add, change, set()), {})
        self.assertEqual(reconcile(clear, change, {"12"}), {})

    def test_restart_checkpoint_and_revision_only_change(self):
        first = observe('{"rx":[{"o":"1200509_029","c":2}]}', 10)
        same = observe('{"rx":[{"o":"1200509_029","c":2}]}', 12)
        altered = observe('{"rx":[{"o":"1200509_029","c":3}]}', 11)
        checkpoint, updates = advance(first, same, {"12"})
        self.assertEqual(updates, {})
        self.assertEqual(checkpoint["12"][0], 12)
        self.assertEqual(advance(checkpoint, altered, {"12"}), (checkpoint, {}))
        self.assertEqual(advance(checkpoint, {}, set()), ({}, {}))

    def test_equal_revision_conflict_is_not_published(self):
        add = observe('{"rx":[{"o":"1200509_029","c":1}]}', 1)
        other = observe('{"rx":[{"o":"1200509_029","c":3}]}', 1)
        self.assertEqual(reconcile(add, other, {"12"}), {})


if __name__ == "__main__":
    unittest.main()
