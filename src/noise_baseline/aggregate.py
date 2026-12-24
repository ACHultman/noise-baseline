"""Counts by category, place and time, and the rule that keeps small counts out of what is published.

`build` makes the full aggregates as tables in DuckDB. They stay in memory for
the analysis. `publish` writes copies with every count from 1 to MIN_CELL - 1
removed, and those copies are the only request data that leaves the machine.
"""

from __future__ import annotations

import csv
import hashlib
import json
from dataclasses import dataclass
from pathlib import Path

import duckdb

from .categories import ERAS, MIN_CELL, NOISE_TYPES, UNKNOWN_AREA
from .fetch import sha256_file
from .sources import LOCAL_AREAS
from .validate import SchemaDriftError

HEAVY_PERMIT_TYPES = ("New Building", "Demolition / Deconstruction")
# Business licence types counted as places people go out to. Counted per area, never listed.
HOSPITALITY_TYPES = {
    "Restaurant": "restaurants",
    "Liquor Establishment": "liquor_establishments",
    "Venue": "venues",
    "Entertainment Facility": "venues",
    "Theatre": "venues",
    "Hall / Spectator Sports Venue": "venues",
}


# The licence dataset's local area is typed in by staff ("manual selection from data custodian").
# These are its known departures from the 22 names. Anything else unknown stops the run.
LICENCE_AREA_ALIASES = {"Arbutus-Ridge": "Arbutus Ridge"}
LICENCE_AREAS_OUTSIDE = ("", "Out of Town", "UBC")


@dataclass(frozen=True)
class Table:
    name: str
    description: str
    # column -> (duckdb type, description). Order is the file's column order.
    columns: dict[str, tuple[str, str]]
    # SQL for the full, unsuppressed aggregate.
    sql: str
    # Columns that hold counts subject to the minimum cell rule.
    counts: tuple[str, ...] = ("n",)
    # If set, a lone suppressed cell within this group takes its smallest neighbour with it.
    secondary_group: tuple[str, ...] = ()


_N = ("INTEGER", f"Number of requests. Null when the count is from 1 to {MIN_CELL - 1}.")
_SUPPRESSED = ("BOOLEAN", "True when the count was withheld under the minimum cell rule.")
_CATEGORY = ("VARCHAR", "Category key from categories.py. 'noise' is both noise types together.")
_AREA = ("VARCHAR", f"One of the 22 local areas, or '{UNKNOWN_AREA}' when the city published none.")
_YEAR = ("SMALLINT", "Year the request was opened, Vancouver time.")
_CHANNEL = ("VARCHAR", "How the request arrived: Phone, Web, Mobile app, E-mail or Other.")
_DAYPART = ("VARCHAR", "night (22:00 to 06:59), morning (07:00 to 11:59), afternoon (12:00 to 16:59), evening (17:00 to 21:59), by the time the request was opened.")
_HOUR = ("TINYINT", "Hour the request was opened, 0 to 23, Vancouver time. When it was filed, not when the noise happened.")

_ERA_CASE = "case " + " ".join(f"when year between {lo} and {hi} then '{key}'" for key, _, lo, hi in ERAS) + " end"

TABLES: tuple[Table, ...] = (
    Table(
        "area_year",
        "Requests by category, local area and year.",
        {"category": _CATEGORY, "area": _AREA, "year": _YEAR, "n": _N, "suppressed": _SUPPRESSED},
        "select category, area, year, count(*)::integer as n from requests group by all",
    ),
    Table(
        "area_year_daypart",
        "Requests by category, local area, year and part of the day.",
        {"category": _CATEGORY, "area": _AREA, "year": _YEAR, "daypart": _DAYPART, "n": _N, "suppressed": _SUPPRESSED},
        "select category, area, year, daypart, count(*)::integer as n from requests group by all",
        secondary_group=("category", "area", "year"),
    ),
    Table(
        "city_year_channel",
        "City-wide requests by category, year and channel.",
        {"category": _CATEGORY, "year": _YEAR, "channel": _CHANNEL, "n": _N, "suppressed": _SUPPRESSED},
        "select category, year, channel_group as channel, count(*)::integer as n from requests group by all",
    ),
    Table(
        "city_year_month",
        "City-wide requests by category, year and month.",
        {"category": _CATEGORY, "year": _YEAR, "month": ("TINYINT", "Month, 1 to 12."), "n": _N, "suppressed": _SUPPRESSED},
        "select category, year, month, count(*)::integer as n from requests group by all",
    ),
    Table(
        "city_month_channel",
        "City-wide requests by category, month and channel.",
        {"category": _CATEGORY, "year": _YEAR, "month": ("TINYINT", "Month, 1 to 12."), "channel": _CHANNEL, "n": _N, "suppressed": _SUPPRESSED},
        "select category, year, month, channel_group as channel, count(*)::integer as n from requests group by all",
    ),
    Table(
        "city_year_hour",
        "City-wide requests by category, year, hour of day and channel.",
        {"category": _CATEGORY, "year": _YEAR, "hour": _HOUR, "channel": _CHANNEL, "n": _N, "suppressed": _SUPPRESSED},
        "select category, year, hour, channel_group as channel, count(*)::integer as n from requests group by all",
    ),
    Table(
        "city_year_dow",
        "City-wide requests by category, year, day of week and part of the day.",
        {"category": _CATEGORY, "year": _YEAR, "dow": ("TINYINT", "ISO day of week, 1 Monday to 7 Sunday."), "daypart": _DAYPART, "n": _N, "suppressed": _SUPPRESSED},
        "select category, year, dow, daypart, count(*)::integer as n from requests group by all",
    ),
    Table(
        "area_era_hour",
        "Requests by category, local area and hour of day, pooled over two eras.",
        {"category": _CATEGORY, "area": _AREA, "era": ("VARCHAR", "'2010-2017' (phone and e-mail) or '2018-now' (web form and app available). Requests before 2010 are left out."), "hour": _HOUR, "n": _N, "suppressed": _SUPPRESSED},
        f"select category, area, {_ERA_CASE} as era, hour, count(*)::integer as n from requests where year >= {ERAS[0][2]} group by all",
    ),
    Table(
        "type_year",
        "City-wide requests by the city's own service request type and year.",
        {"type": ("VARCHAR", "The city's service request type, verbatim."), "category": _CATEGORY, "year": _YEAR, "n": _N, "suppressed": _SUPPRESSED},
        "select type, category, year, count(*)::integer as n from requests group by all",
    ),
    Table(
        "noise_type_month_channel",
        "City-wide requests under each of the two noise types, by month and channel.",
        {"type": ("VARCHAR", "One of the two noise types, verbatim."), "year": _YEAR, "month": ("TINYINT", "Month, 1 to 12."), "channel": _CHANNEL, "n": _N, "suppressed": _SUPPRESSED},
        "select type, year, month, channel_group as channel, count(*)::integer as n from requests where type in ("
        + ", ".join(f"'{t}'" for t in NOISE_TYPES)
        + ") group by all",
    ),
    Table(
        "area_facts",
        "One row per local area: 2021 census figures built from dissemination areas, and counts of licensed premises.",
        {
            "area": ("VARCHAR", "One of the 22 local areas."),
            "population": ("INTEGER", "Population, 2021 Census, summed over the dissemination areas assigned to the area."),
            "dwellings_occupied": ("INTEGER", "Private dwellings occupied by usual residents, 2021."),
            "renter_share": ("DOUBLE", "Renter households over all households, 2021 (25% sample)."),
            "apartment_share": ("DOUBLE", "Dwellings in apartment buildings of any height over all occupied dwellings, 2021. Suites in houses are not counted."),
            "highrise_share": ("DOUBLE", "Dwellings in apartment buildings of five or more storeys over all occupied dwellings, 2021."),
            "single_detached_share": ("DOUBLE", "Single-detached houses over all occupied dwellings, 2021."),
            "licence_year": ("SMALLINT", "The business licence year the three counts below are from."),
            "restaurants": ("INTEGER", f"Issued 'Restaurant' business licences. Null when from 1 to {MIN_CELL - 1}."),
            "liquor_establishments": ("INTEGER", f"Issued 'Liquor Establishment' business licences. Null when from 1 to {MIN_CELL - 1}."),
            "venues": ("INTEGER", f"Issued licences for venues, theatres, halls and entertainment facilities. Null when from 1 to {MIN_CELL - 1}."),
            "hospitality": ("INTEGER", f"The three counts above added together. Null when from 1 to {MIN_CELL - 1}, or when it would reveal a withheld part."),
        },
        "select * from area_facts_full",
        counts=("restaurants", "liquor_establishments", "venues", "hospitality"),
    ),
    Table(
        "area_year_permits",
        "Building permits issued, by local area and year.",
        {
            "area": ("VARCHAR", "One of the 22 local areas."),
            "year": _YEAR,
            "permits_all": ("INTEGER", f"Building permits issued. Null when from 1 to {MIN_CELL - 1}."),
            "permits_heavy": ("INTEGER", f"Of those, new buildings and demolitions. Null when from 1 to {MIN_CELL - 1}."),
        },
        "select * from area_year_permits_full",
        counts=("permits_all", "permits_heavy"),
    ),
)
TABLES_BY_NAME = {t.name: t for t in TABLES}


def _read_csv(path: Path, required: tuple[str, ...]) -> list[dict]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        rows = list(csv.DictReader(handle))
    if not rows or any(c not in rows[0] for c in required):
        raise SchemaDriftError(f"{path.name}: expected columns {required}, got {list(rows[0]) if rows else 'no rows'}")
    return rows


def load_permits(con: duckdb.DuckDBPyConnection, path: Path) -> dict:
    rows = _read_csv(path, ("issueyear", "geolocalarea", "typeofwork", "n"))
    types = {r["typeofwork"] for r in rows}
    missing = [t for t in HEAVY_PERMIT_TYPES if t not in types]
    if missing:
        raise SchemaDriftError(f"issued-building-permits: type of work {missing} no longer present")
    counts: dict[tuple[str, int], list[int]] = {}
    unplaced = 0
    for r in rows:
        n = int(r["n"])
        area = r["geolocalarea"]
        if area == "":
            unplaced += n
            continue
        if area not in LOCAL_AREAS:
            raise SchemaDriftError(f"issued-building-permits: local area {area!r} is not one of the 22")
        cell = counts.setdefault((area, int(r["issueyear"])), [0, 0])
        cell[0] += n
        if r["typeofwork"] in HEAVY_PERMIT_TYPES:
            cell[1] += n
    con.execute("create or replace table area_year_permits_full(area varchar, year smallint, permits_all integer, permits_heavy integer)")
    con.executemany("insert into area_year_permits_full values (?, ?, ?, ?)", [(a, y, v[0], v[1]) for (a, y), v in sorted(counts.items())])
    years = sorted({y for _, y in counts})
    return {"rows_counted": sum(v[0] for v in counts.values()), "without_local_area": unplaced, "first_year": years[0], "last_year": years[-1]}


def load_area_facts(con: duckdb.DuckDBPyConnection, census: dict, licences_path: Path, licence_year: int) -> dict:
    rows = _read_csv(licences_path, ("folderyear", "localarea", "businesstype", "status", "n"))
    types = {r["businesstype"] for r in rows}
    missing = [t for t in ("Restaurant", "Liquor Establishment") if t not in types]
    if missing:
        raise SchemaDriftError(f"business-licences: business type {missing} no longer present")
    folder = f"{licence_year % 100:02d}"
    if folder not in {r["folderyear"] for r in rows}:
        raise SchemaDriftError(f"business-licences: no licences for folder year {folder}")
    counts = {a: {"restaurants": 0, "liquor_establishments": 0, "venues": 0} for a in LOCAL_AREAS}
    unplaced = 0
    for r in rows:
        group = HOSPITALITY_TYPES.get(r["businesstype"])
        if group is None or r["folderyear"] != folder or r["status"] != "Issued":
            continue
        area = LICENCE_AREA_ALIASES.get(r["localarea"], r["localarea"])
        if area in LICENCE_AREAS_OUTSIDE:
            unplaced += int(r["n"])
            continue
        if area not in LOCAL_AREAS:
            raise SchemaDriftError(f"business-licences: local area {area!r} is not one of the 22")
        counts[area][group] += int(r["n"])
    con.execute(
        "create or replace table area_facts_full(area varchar, population integer, dwellings_occupied integer,"
        " renter_share double, apartment_share double, highrise_share double, single_detached_share double,"
        " licence_year smallint, restaurants integer, liquor_establishments integer, venues integer, hospitality integer)"
    )
    for c in census["areas"]:
        k = counts[c["area"]]
        con.execute(
            "insert into area_facts_full values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [c["area"], c["population"], c["dwellings_occupied"], c["renter_share"], c["apartment_share"], c["highrise_share"],
             c["single_detached_share"], licence_year, k["restaurants"], k["liquor_establishments"], k["venues"], sum(k.values())],
        )
    return {"licence_year": licence_year, "hospitality_licences": sum(sum(k.values()) for k in counts.values()), "without_local_area": unplaced}


def build(con: duckdb.DuckDBPyConnection) -> None:
    """Create every full aggregate as a table named `full_<name>`."""
    for table in TABLES:
        con.execute(f"create or replace table full_{table.name} as {table.sql}")


def suppress(con: duckdb.DuckDBPyConnection, table: Table, min_cell: int = MIN_CELL) -> str:
    """Create `pub_<name>`: the aggregate with small counts withheld. Returns the table name."""
    source, target = f"full_{table.name}", f"pub_{table.name}"
    keys = [c for c in table.columns if c not in table.counts and c != "suppressed"]
    if table.counts == ("n",):
        small = f"n < {min_cell}"
        if table.secondary_group:
            # One withheld cell in a group could be recovered by subtracting the others from the
            # group's total, which is published in another table. Withhold the next smallest too.
            group = ", ".join(table.secondary_group)
            small = (
                f"(n < {min_cell} or (count(*) filter (n < {min_cell}) over (partition by {group}) = 1"
                f" and row_number() over (partition by {group} order by (n < {min_cell}), n, {', '.join(keys)}) = 1))"
            )
        con.execute(
            f"create or replace table {target} as select {', '.join(keys)},"
            f" case when not s then n end as n, s as suppressed"
            f" from (select *, {small} as s from {source} where n > 0) order by {', '.join(keys)}"
        )
    else:
        cols = []
        for column in table.columns:
            if column == "hospitality":
                # The sum is withheld if it is small, or if exactly one part is withheld (it would give that part away).
                parts = [c for c in table.counts if c != "hospitality"]
                withheld = " + ".join(f"({p} between 1 and {min_cell - 1})::int" for p in parts)
                cols.append(f"case when hospitality between 1 and {min_cell - 1} or ({withheld}) = 1 then null else hospitality end as hospitality")
            elif column in table.counts:
                cols.append(f"case when {column} between 1 and {min_cell - 1} then null else {column} end as {column}")
            else:
                cols.append(column)
        con.execute(f"create or replace table {target} as select {', '.join(cols)} from {source} order by {', '.join(keys)}")
    return target


def rows_digest(con: duckdb.DuckDBPyConnection, relation: str) -> str:
    """A checksum of a table's contents that does not depend on how Parquet wrote them."""
    digest = hashlib.sha256()
    for row in con.execute(f"select * from {relation} order by all").fetchall():
        digest.update(json.dumps(row, default=str).encode() + b"\n")
    return digest.hexdigest()


def publish(con: duckdb.DuckDBPyConnection, out_dir: Path, min_cell: int = MIN_CELL) -> list[dict]:
    """Write every table to Parquet with the minimum cell rule applied. Returns manifest entries."""
    out_dir.mkdir(parents=True, exist_ok=True)
    entries = []
    for table in TABLES:
        target = suppress(con, table, min_cell)
        actual = {r[0]: r[1] for r in con.execute(f"describe {target}").fetchall()}
        expected = {name: spec[0] for name, spec in table.columns.items()}
        if actual != expected:
            raise RuntimeError(f"{table.name}: columns are {actual}, the data dictionary says {expected}")
        # The rule is checked on the way out, separately from the code that applies it.
        for column in table.counts:
            leaked = con.execute(f"select count(*) from {target} where {column} between 1 and {min_cell - 1}").fetchone()[0]
            if leaked:
                raise RuntimeError(f"{table.name}.{column}: {leaked} cells below the minimum cell size would be published")
        path = out_dir / f"{table.name}.parquet"
        con.execute(f"copy {target} to '{path}' (format parquet, compression snappy, row_group_size 100000)")
        rows = con.execute(f"select count(*) from {target}").fetchone()[0]
        withheld = con.execute(
            f"select count(*) from {target} where " + (" or ".join(f"{c} is null" for c in table.counts))
            if table.counts != ("n",)
            else f"select count(*) from {target} where suppressed"
        ).fetchone()[0]
        entries.append(
            {
                "name": table.name,
                "file": path.name,
                "description": table.description,
                "rows": rows,
                "rows_withheld": withheld,
                "bytes": path.stat().st_size,
                "sha256": sha256_file(path),
                # Of the rows, not the file: the same rows encode to different bytes on different machines.
                "rows_sha256": rows_digest(con, target),
                "columns": [{"name": n, "type": t, "description": d} for n, (t, d) in table.columns.items()],
            }
        )
    return entries


def data_dictionary(entries: list[dict], min_cell: int = MIN_CELL) -> str:
    """The data dictionary as Markdown, generated from the same definitions the files are checked against."""
    lines = [
        "# Data dictionary",
        "",
        "Generated by the pipeline from `src/noise_baseline/aggregate.py`. Do not edit by hand.",
        "",
        f"Every file is Parquet with snappy compression, in `site/data/`. A count from 1 to {min_cell - 1} is never published:",
        "the row is kept, `n` is null and `suppressed` is true. A cell with no requests has no row.",
        "",
    ]
    for e in entries:
        lines += [f"## `{e['file']}`", "", f"{e['description']} {e['rows']:,} rows, {e['rows_withheld']:,} with a count withheld, {e['bytes']:,} bytes.", "", "| Column | Type | Meaning |", "| --- | --- | --- |"]
        lines += [f"| `{c['name']}` | {c['type']} | {c['description']} |" for c in e["columns"]]
        lines.append("")
    return "\n".join(lines)


def write_manifest(path: Path, manifest: dict) -> None:
    path.write_text(json.dumps(manifest, indent=1, ensure_ascii=False) + "\n")
