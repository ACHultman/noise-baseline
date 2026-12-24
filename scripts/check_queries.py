"""Run SQL statements the explorer showed in real DuckDB and compare with what the page computed.

Input: a JSON file [{"sql": ..., "rows": [...]}, ...] written by the browser test.
The page's SQL reads the published files by URL. Here the URL prefix is swapped for the local folder.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import duckdb


def main(path: str, data_dir: str) -> int:
    queries = json.loads(Path(path).read_text())
    con = duckdb.connect()
    failures = 0
    for q in queries:
        sql, count = re.subn(r"from 'https?://[^']*/data/([a-z_]+\.parquet)'", lambda m: f"from '{Path(data_dir) / m.group(1)}'", q["sql"])
        if count != 1:
            print(f"could not find the file in: {q['sql']}")
            failures += 1
            continue
        cursor = con.execute(sql)
        names = [d[0] for d in cursor.description]
        expected = [{n: (int(v) if n in ("n", "withheld") and v is not None else v) for n, v in zip(names, row, strict=True)} for row in cursor.fetchall()]
        if expected != q["rows"]:
            failures += 1
            print(f"MISMATCH\n{q['sql']}\n duckdb: {expected[:3]}\n page:   {q['rows'][:3]}")
    print(f"{len(queries) - failures} of {len(queries)} queries match DuckDB")
    return 1 if failures or not queries else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1], sys.argv[2]))
