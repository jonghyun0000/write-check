# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb==2.0.1"]
# ///
"""Run with uv run scripts/evaluate-persona-entry.py /path/to/ko_KR.parquet."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess

import duckdb


EXPECTED_SHA256 = "8128b83c300c0f9f128580f6a5f0aafadf9b87c4fb9a6fff7ad8c141be320332"
EXPECTED_ROWS = 1_000_000
SOURCE = "https://catalog.ngc.nvidia.com/orgs/nvidia/nemotron-personas/resources/nemotron-personas-dataset-ko_kr/0.0.1"
# Only labels that explicitly identify an undergraduate. Age and educational attainment do not establish enrollment.
ENROLLED = "대학생|전문대학생|대학(교)? ?재학(생|중)?|전문대(학)? ?재학(생|중)?"
COHORT_SQL = " OR ".join(
    f"regexp_full_match(coalesce(trim({field}), ''), ?)"
    for field in ("occupation", "education_level", "economic_activity_status")
)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("parquet", type=Path)
    args = ap.parse_args()
    with args.parquet.open("rb") as source:
        digest = hashlib.file_digest(source, "sha256").hexdigest()
    if digest != EXPECTED_SHA256:
        raise SystemExit("Expected the original NVIDIA Korea Extended 0.0.1 Parquet.")
    with duckdb.connect() as db:
        db.execute("SET threads = 4")
        source = str(args.parquet)
        fields = db.execute("DESCRIBE SELECT * FROM read_parquet(?)", [source]).fetchall()
        rows, ids, empty_ids, regions, districts, distinct_texts, min_age, max_age = db.execute("""
            SELECT count(*), count(DISTINCT uuid), count_if(uuid IS NULL OR trim(uuid) = ''),
                   count(DISTINCT region), count(DISTINCT district), count(DISTINCT persona),
                   min(age), max(age) FROM read_parquet(?)
        """, [source]).fetchone()
        if (rows, ids, empty_ids) != (EXPECTED_ROWS, EXPECTED_ROWS, 0):
            raise SystemExit("Expected 1,000,000 rows with distinct, nonempty UUIDs.")
        db.execute(f"""
            SELECT persona, age BETWEEN 19 AND 24, ({COHORT_SQL}) FROM read_parquet(?)
        """, [ENROLLED, ENROLLED, ENROLLED, source])
        worker = Path(__file__).with_suffix(".mjs")
        command = ["node", "--experimental-strip-types", str(worker)]
        with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8") as child:
            try:
                while batch := db.fetchmany(1024):
                    records = [(text, len(text or ""), youth, enrolled) for text, youth, enrolled in batch]
                    child.stdin.write(json.dumps(records, ensure_ascii=False, separators=(",", ":")) + "\n")
                child.stdin.close()
                output = child.stdout.read()
                if child.wait():
                    raise SystemExit("The analysis worker did not complete.")
            except BaseException:
                child.kill()
                raise
    result = json.loads(output)
    result["dataset"] = {
        "source": SOURCE, "version": "0.0.1", "sha256": digest,
        "bytes": args.parquet.stat().st_size, "rows": rows, "distinctIds": ids,
        "columns": len(fields), "regions": regions, "districts": districts,
        "distinctInputTexts": distinct_texts, "ageRange": [min_age, max_age],
    }
    print(json.dumps(result, ensure_ascii=False, indent=2))
    if result["groups"]["all"]["rows"] != rows or result["failures"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
