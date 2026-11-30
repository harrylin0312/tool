"""Classify historical evidence and publish independently corroborated isolated rows."""
import argparse
from collections import Counter, defaultdict
import csv
from datetime import datetime, timezone
from hashlib import sha256
import json
import os
from pathlib import Path
import sys
import unicodedata

from migrate import HistoryHTML, key


def normalize(value):
    return " ".join(unicodedata.normalize("NFC", value or "").split())


def review_token(source, ident, row):
    canonical = json.dumps([source, ident, row], sort_keys=True, ensure_ascii=False)
    return sha256(canonical.encode()).hexdigest()


def main():
    parser = argparse.ArgumentParser()
    for name in ("product", "repo", "witness", "csv", "html", "references", "audit"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--preserve", action="store_true", help="Retain all historical source rows as private evidence")
    parser.add_argument("--approved", type=Path, help="JSON list of explicitly reviewed candidate tokens")
    args = parser.parse_args()
    if not (args.repo.parent / ".isolated-migration").is_file() or args.repo.parent != args.witness.parent:
        raise SystemExit("Dedicated migration directory and sibling witness required")
    if args.audit.exists():
        raise SystemExit("Use a new audit output path")
    sys.path.insert(0, str(args.product / "native-v2"))
    from core.repository import Repository
    html = HistoryHTML()
    html.feed(args.html.read_text())
    html_ids = Counter(row["id"] for row in html.rows)
    with args.csv.open(encoding="utf-8-sig", newline="") as stream:
        csv_rows = list(csv.DictReader(stream))
    manual = json.loads(args.references.read_text())
    approved = json.loads(args.approved.read_text()) if args.approved else []
    if not isinstance(approved, list) or not all(isinstance(token, str) for token in approved):
        raise SystemExit("Invalid approved token list")
    sources = {
        "csv": [(str(i), row, key(row["Date"], row["User"], row["Message"], csv_row=True),
                 row["User"], row["Message"]) for i, row in enumerate(csv_rows, 1)],
        "html": [(row["id"], row, key(row["time"], row.get("name"), row.get("original")),
                  row.get("name"), row.get("original")) for row in html.rows],
    }
    grouped = {}
    for source, rows in sources.items():
        groups = defaultdict(list)
        for ident, row, identity, *_ in rows:
            if identity:
                groups[identity].append((ident, row))
        grouped[source] = groups

    with Repository(args.repo, witness=args.witness) as repo:
        with repo.transaction():
            base = {kind: count for kind, count in repo.db.execute("SELECT kind,count(*) FROM objects GROUP BY kind")}
            before = repo.db.execute("SELECT count(*) FROM legacy_views WHERE visible=1").fetchone()[0]
            authors = {r[0]: json.loads(r[1]).get("name") for r in repo.db.execute(
                "SELECT native_id,data FROM objects WHERE kind='author'")}
            exact = defaultdict(list)
            same_minute = defaultdict(set)
            same_text_time = set()
            same_body_minute = set()
            same_author_time = set()
            same_pair = set()
            near_time = set()
            for uid, nid, raw in repo.db.execute(
                "SELECT id,native_id,data FROM objects WHERE kind='message' AND presence='observed'"):
                value = json.loads(raw)
                ts, author, body = value["sent_at"], authors.get(value.get("author")), value.get("body")
                if not isinstance(ts, int) or not author or not isinstance(body, str) or not body:
                    continue
                exact[ts, author, body].append((uid, nid))
                normal = normalize(author), normalize(body)
                same_minute[ts // 60, *normal].add(ts)
                same_text_time.add((ts, normal[1]))
                same_body_minute.add((ts // 60, normal[1]))
                same_author_time.add((ts, normal[0]))
                same_pair.add(normal)
                near_time.update((ts + offset, *normal) for offset in (-1, 0, 1))
            edges = dict(repo.db.execute("SELECT child,target_native FROM replies"))
            html_map = dict(repo.db.execute(
                "SELECT legacy_id,object_id FROM legacy_assertions WHERE source='local-bilingual-html'"))
            ids = dict(repo.db.execute("SELECT id,native_id FROM objects WHERE kind='message'"))

        by_source = {source: Counter() for source in sources}
        classifications = []
        candidates = {}
        duplicates = set()
        existing_native_pairs = 0
        for identity, matches in grouped["csv"].items():
            other = grouped["html"].get(identity, [])
            if len(matches) == len(other) == 1 and other[0][0] and html_ids[other[0][0]] == 1:
                if len(exact.get(identity, [])) == 1:
                    existing_native_pairs += 1
                elif identity not in exact:
                    duplicates.add(identity)
        for source, rows in sources.items():
            for ident, row, identity, author, body in rows:
                if not identity:
                    reason = "time_precision" if author and body else "missing_author_or_body"
                elif len(grouped[source][identity]) > 1 or (source == "html" and html_ids[ident] > 1):
                    reason = "duplicate_in_source"
                elif identity in exact:
                    reason = "native_exact" if len(exact[identity]) == 1 else "multiple_native_matches"
                else:
                    ts, name, text = identity
                    a, b = normalize(name), normalize(text)
                    if (ts // 60, a, b) in same_minute:
                        reason = "timestamp_or_format_candidate"
                    elif (ts, b) in same_text_time or (ts // 60, b) in same_body_minute:
                        reason = "author_candidate"
                    elif (ts, a) in same_author_time:
                        reason = "body_candidate"
                    elif (ts, a, b) in near_time or (a, b) in same_pair:
                        reason = "different_time_candidate"
                    elif identity in duplicates:
                        reason = "corroborated_no_native"
                    else:
                        reason = "no_native_candidate"
                    if source == "csv" and reason == "corroborated_no_native":
                        token = review_token(source, ident, [row, grouped["html"][identity][0]])
                        candidates[token] = (ident, row, identity)
                by_source[source][reason] += 1
                if reason != "native_exact":
                    classifications.append({"source": source, "id": ident, "reason": reason})
        if set(approved) - candidates.keys():
            raise SystemExit("Approval includes an unknown or stale candidate")

        valid_html = {r["id"]: r for r in html.rows if r["id"] and html_ids[r["id"]] == 1}
        reference_counts = Counter()
        parent_evidence = Counter()
        for idx, pair in enumerate(manual, 1):
            child, parent = "m" + str(pair.get("child")), "m" + str(pair.get("parent"))
            child_uid, parent_uid = html_map.get(child), html_map.get(parent)
            if pair.get("parent") is None:
                reason = "no_reviewed_target"
            elif not child_uid or not parent_uid:
                reason = "unmapped_endpoint"
            elif (valid_html[child].get("original"), valid_html[child].get("name")) != (pair.get("body"), pair.get("sender")):
                reason = "unverified_namespace"
            elif edges.get(child_uid) == ids[parent_uid]:
                reason = "native_confirmed"
            elif edges.get(child_uid):
                reason = "native_conflict"
            else:
                reason = "native_edge_absent"
                parent_row = valid_html[parent]
                parent_time = key(parent_row["time"], parent_row.get("name"), parent_row.get("original"))
                child_row = valid_html[child]
                child_time = key(child_row["time"], child_row.get("name"), child_row.get("original"))
                fragment = normalize(pair.get("fragment")).rstrip("….")
                prefix = len(fragment) >= 8 and normalize(parent_row.get("original")).startswith(fragment)
                correct_author = normalize(pair.get("name")) == normalize(parent_row.get("name"))
                earlier = parent_time and child_time and parent_time[0] < child_time[0]
                detail = ("prefix_author_and_order" if prefix and correct_author and earlier
                          else "requires_review")
                parent_evidence[detail] += 1
                if args.preserve:
                    repo.preserve_legacy("manual-reference-review-v2", str(idx), "ui-derived",
                                         {"review": detail, "childHtmlId": child, "parentHtmlId": parent})
            reference_counts[reason] += 1
            classifications.append({"source": "manual-reference", "row": idx, "reason": reason})
        if args.preserve:
            for ident, row, *_ in sources["csv"]:
                repo.preserve_legacy("app-csv-historical", ident, "app-export", row)
            for index, row in enumerate(html.rows, 1):
                ident = row["id"]
                if not ident or html_ids[ident] != 1:
                    repo.preserve_legacy("local-bilingual-html-unqualified", str(index), "legacy-html", row)
                else:
                    repo.preserve_legacy("local-bilingual-html", ident, "legacy-html", row)
        for token in sorted(set(approved)):
            ident, row, (ts, author, body) = candidates[token]
            repo.preserve_legacy("app-csv-historical", ident, "app-export", row)
            repo.publish_legacy("app-csv-historical", ident, body=body, author=author,
                                timestamp=datetime.fromtimestamp(ts, timezone.utc).isoformat(),
                                precision="second", confidence="reviewed", reviewed=True)
        if not repo.verify():
            raise RuntimeError("Repository verification failed")
        with repo.transaction():
            after = repo.db.execute("SELECT count(*) FROM legacy_views WHERE visible=1").fetchone()[0]
            evidence = repo.db.execute("SELECT count(*) FROM legacy_records").fetchone()[0]
            translated = repo.db.execute("SELECT count(*) FROM translations").fetchone()[0]

    audit = {"rows": classifications, "candidates": [{"token": token, "csvId": v[0],
             "htmlId": grouped["html"][v[2]][0][0]} for token, v in candidates.items()]}
    fd = os.open(args.audit, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as handle:
        json.dump(audit, handle, ensure_ascii=False)
    print(json.dumps({"classifications": by_source, "exactCsvHtmlPairsAlreadyInNative": existing_native_pairs,
        "exactCsvHtmlPairsWithoutNative": len(duplicates), "reviewableCanonicalRows": len(candidates),
        "approvedCanonicalRows": len(set(approved)), "referenceReview": reference_counts,
        "manualParentEvidence": parent_evidence,
        "htmlTranslationsAvailable": sum(bool(row.get("translation", "").strip()) for row in html.rows),
        "nativeRows": base.get("message", 0), "legacyVisibleBefore": before, "legacyVisibleAfter": after,
        "preservedLegacyEvidenceRows": evidence, "translations": translated}))


if __name__ == "__main__":
    main()
