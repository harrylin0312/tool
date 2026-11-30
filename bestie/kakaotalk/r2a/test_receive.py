import unittest

from receive import row_for


class StreamContract(unittest.TestCase):
    def test_text_preserves_string_ids_and_does_not_invent_source_fields(self):
        event = dict(chatId="1", id="9007199254740993", senderId="9", kind="text",
                     deleted=False, text="fixture", sentAt="2026-01-01T00:00:00Z")
        row, author = row_for(event, "1")
        self.assertEqual(row["id"], event["id"])
        self.assertEqual(author["id"], "9")
        for field in ("scope", "thread", "revision"):
            self.assertNotIn(field, row)
        self.assertIsNone(row_for(event, "2"))
        self.assertIsNone(row_for(dict(event, deleted=True), "1"))
        with self.assertRaises(ValueError):
            row_for(dict(event, id=9007199254740993), "1")


if __name__ == "__main__":
    unittest.main()
