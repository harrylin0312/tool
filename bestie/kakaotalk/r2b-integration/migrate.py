"""Conservative, room-bound historical migration into an isolated P2 repository."""
import argparse
from collections import Counter, defaultdict
import csv
from datetime import datetime
from html.parser import HTMLParser
import json
import os
import re
from pathlib import Path
import sys
from zoneinfo import ZoneInfo

FIELDS = {"name", "original", "translation"}

class HistoryHTML(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.rows = []
        self.row = None
        self.stack = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "article":
            self.row = {"id": attrs.get("id"), "time": None}
            self.stack = []
        if self.row is None:
            return
        if tag == "time":
            self.row["time"] = attrs.get("datetime")
        field = next((f for f in attrs.get("class", "").split() if f in FIELDS), None)
        active = field or (self.stack[-1][1] if self.stack else None)
        if tag == "br" and active:
            self.row[active] = self.row.get(active, "") + "\n"
        if tag not in {"br", "img", "hr", "input", "wbr"}:
            self.stack.append((tag, active))

    def handle_endtag(self, tag):
        if self.row is None:
            return
        if tag == "article":
            self.rows.append(self.row)
            self.row = None
        else:
            for i in range(len(self.stack) - 1, -1, -1):
                if self.stack[i][0] == tag:
                    del self.stack[i:]
                    break

    def handle_data(self, data):
        if self.row is not None and self.stack and self.stack[-1][1]:
            field = self.stack[-1][1]
            self.row[field] = self.row.get(field, "") + data


def key(stamp, name, body, *, csv_row=False):
    if not all(isinstance(value, str) and value for value in (stamp, name, body)):
        return None
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})?", stamp):
        return None
    try:
        dt = datetime.fromisoformat(stamp)
    except ValueError:
        return None
    if dt.tzinfo is None:
        if not csv_row or len(stamp) != 19:
            return None
        dt = dt.replace(tzinfo=ZoneInfo("Asia/Taipei"))
    if dt.microsecond or len(stamp.split("T")[-1]) < 8:
        return None
    return int(dt.timestamp()), name, body


def read_group(rows, target, key_for, audit, source):
    grouped = defaultdict(list)
    for ident, row in rows:
        grouped[key_for(row)].append((ident, row))
    outcomes = Counter()
    unique = {}
    for identity, entries in grouped.items():
        candidates = target.get(identity, [])
        for ident, row in entries:
            reason = ("insufficient_evidence" if identity is None else
                      "ambiguous_source" if len(entries) != 1 else
                      "missing_native" if not candidates else
                      "ambiguous_native" if len(candidates) != 1 else "unique")
            outcomes[reason] += 1
            if reason == "unique":
                unique[ident] = candidates[0], row
            else:
                audit.append({"source": source, "id": ident, "reason": reason,
                              "candidateCount": len(candidates)})
    return unique, dict(outcomes)


def main():
    parser = argparse.ArgumentParser()
    for flag in ("product", "repo", "witness", "csv", "html", "references", "audit"):
        parser.add_argument("--" + flag, required=True, type=Path)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if not (args.repo.parent / ".isolated-migration").is_file() or args.repo.parent != args.witness.parent:
        raise SystemExit("Dedicated migration directory and sibling witness required")
    if args.audit.exists():
        raise SystemExit("Use a new audit output path")
    sys.path.insert(0, str(args.product / "native-v2"))
    from core.repository import Repository
    html = HistoryHTML()
    html.feed(args.html.read_text())
    with args.csv.open(encoding="utf-8-sig", newline="") as handle:
        csv_rows = list(csv.DictReader(handle))
    references = json.loads(args.references.read_text())
    audit = []
    with Repository(args.repo, witness=args.witness) as repo:
        with repo.transaction():
            authors = {row["native_id"]: json.loads(row["data"]).get("name")
                       for row in repo.db.execute("SELECT native_id,data FROM objects WHERE kind='author'")}
            target = defaultdict(list)
            for row in repo.db.execute("SELECT id,native_id,data,input_version FROM objects WHERE kind='message' AND presence='observed'"):
                data = json.loads(row["data"])
                author = authors.get(data.get("author"))
                if author and isinstance(data.get("body"), str) and data["body"]:
                    target[data["sent_at"], author, data["body"]].append(dict(row))
            native_replies = dict(repo.db.execute("SELECT child,target_native FROM replies"))
            prior_translations = {(r[0], r[1]): r[2] for r in repo.db.execute(
                "SELECT message,original_version,text FROM translations WHERE locale='zh-Hant'")}
        csv_matches, csv_counts = read_group(
            [(str(i), r) for i, r in enumerate(csv_rows, 1)], target,
            lambda r: key(r["Date"], r["User"], r["Message"], csv_row=True), audit, "app-csv")
        ids = Counter(r["id"] for r in html.rows)
        html_matches, html_counts = read_group(
            [(r["id"] if r["id"] and ids[r["id"]] == 1 else f"unqualified:{i}", r)
             for i, r in enumerate(html.rows, 1)], target,
            lambda r: key(r["time"], r.get("name"), r.get("original")), audit, "bilingual-html")
        for ident in list(html_matches):
            if ident.startswith("unqualified:"):
                del html_matches[ident]
                html_counts["unique"] -= 1
                html_counts["unqualified_html_id"] = html_counts.get("unqualified_html_id", 0) + 1
                audit.append({"source": "bilingual-html", "id": ident, "reason": "unqualified_html_id"})
        translations = {}
        for ident, (native, row) in html_matches.items():
            text = row.get("translation", "")
            if not text.strip():
                continue
            existing = prior_translations.get((native["id"], native["input_version"]))
            if existing is not None and existing != text:
                audit.append({"source": "bilingual-html", "id": ident,
                              "reason": "existing_translation_conflict"})
            else:
                translations[ident] = text
        translation_count = len(translations)
        reference_counts = Counter()
        for index, pair in enumerate(references, 1):
            child, parent = str(pair.get("child")), str(pair.get("parent"))
            # A numeric suffix is only a diagnostic hint. It never authorizes a write.
            child_match = html_matches.get("m" + child)
            parent_match = html_matches.get("m" + parent)
            if pair.get("parent") is None:
                reason = "no_reviewed_target"
            elif not child_match or not parent_match:
                reason = "both_endpoints_not_matched"
            elif (child_match[1].get("original") != pair.get("body")
                  or child_match[1].get("name") != pair.get("sender")):
                reason = "unverified_id_namespace"
            elif native_replies.get(child_match[0]["id"]) == parent_match[0]["native_id"]:
                reason = "already_corroborated_by_native"
            else:
                reason = "native_edge_missing_or_conflicting"
            reference_counts[reason] += 1
            audit.append({"source": "reviewed-references", "row": index, "child": child,
                          "parent": parent, "reason": reason})
        if args.apply:
            for ident, (native, row) in html_matches.items():
                repo.preserve_legacy("local-bilingual-html", ident, "legacy-html", row)
                repo.map_legacy("local-bilingual-html", ident, native["id"])
                if ident in translations:
                    repo.translate(native["id"], "zh-Hant", native["input_version"], translations[ident])
            for ident, (native, row) in csv_matches.items():
                repo.preserve_legacy("app-csv-historical", ident, "app-export", row)
            for index, pair in enumerate(references, 1):
                repo.preserve_legacy("reviewed-reference-artifact", str(index), "ui-derived", pair)
            if not repo.verify():
                raise RuntimeError("Repository verification failed")
        with repo.transaction():
            counts = dict(repo.db.execute("""SELECT 'messages',count(*) FROM objects WHERE kind='message'
                UNION ALL SELECT 'threadMembers',count(*) FROM thread_members
                UNION ALL SELECT 'membersWithoutThreadMetadata',count(*) FROM thread_members m
                  WHERE NOT EXISTS (SELECT 1 FROM objects o WHERE o.kind='thread' AND o.native_id=m.thread_native)
                UNION ALL SELECT 'legacyMappings',count(*) FROM legacy_assertions
                UNION ALL SELECT 'translations',count(*) FROM translations"""))
    fd = os.open(args.audit, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as handle:
        json.dump(audit, handle, ensure_ascii=False)
    print(json.dumps({"csvRows":len(csv_rows),"csv":csv_counts,"htmlRows":len(html.rows),
                      "html":html_counts,"eligibleTranslations":translation_count,
                      "reviewedReferences":dict(reference_counts),"counts":counts,
                      "applied":args.apply}))


if __name__ == "__main__":
    main()
