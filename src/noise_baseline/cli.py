"""Command line: `noise-baseline all` reproduces everything."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from . import pipeline, report
from .fetch import Fetcher, FetchError
from .validate import SchemaDriftError


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="noise-baseline", description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    run = sub.add_parser("all", help="download (or reuse the cache), check, build, analyse, publish, write the report")
    run.add_argument("--refresh", action="store_true", help="download everything again instead of using data/raw")
    run.add_argument("--refresh-census", action="store_true", help="rebuild data/reference/census_2021.json from Statistics Canada")
    run.add_argument("--root", type=Path, default=Path.cwd())
    again = sub.add_parser("report", help="re-render the report, README block and site page from the published findings")
    again.add_argument("--root", type=Path, default=Path.cwd())
    args = parser.parse_args(argv)

    root: Path = args.root.resolve()
    if not (root / "pyproject.toml").exists():
        parser.error(f"{root} is not the project directory")
    try:
        if args.command == "all":
            pipeline.run(root, Fetcher(root / "data" / "raw", refresh=args.refresh), refresh_census=args.refresh_census)
        else:
            data = root / "site" / "data"
            report.render_all(root, root / "site", json.loads((data / "findings.json").read_text()), json.loads((data / "manifest.json").read_text()))
    except (SchemaDriftError, FetchError) as error:
        # Nothing has been written to site/data at this point unless every check passed.
        print(f"stopped: {type(error).__name__}: {error}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
