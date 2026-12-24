"""Checks that stop the run when a source is not what this code was written against."""

from __future__ import annotations

import json
from pathlib import Path

import duckdb

from .categories import CATEGORIES
from .sources import CITY_LICENCE, LOCAL_AREAS, PortalDataset


class SchemaDriftError(RuntimeError):
    """A source has changed shape, licence or vocabulary. Nothing is published."""


def check_metadata(dataset: PortalDataset, meta: dict) -> dict:
    """Compare the portal's metadata for a dataset with what is expected.

    Returns the facts worth keeping (title, licence, row count, modified date).
    """
    problems: list[str] = []
    actual = {f["name"]: f["type"] for f in meta.get("fields", [])}
    for name, expected in dataset.fields.items():
        if name not in actual:
            problems.append(f"field '{name}' is missing")
        elif actual[name] != expected:
            problems.append(f"field '{name}' is {actual[name]}, expected {expected}")
    default = meta.get("metas", {}).get("default", {})
    licence = default.get("license")
    if licence != CITY_LICENCE:
        problems.append(f"licence is {licence!r}, expected {CITY_LICENCE!r}")
    rows = default.get("records_count")
    if not isinstance(rows, int) or rows < dataset.min_rows:
        problems.append(f"{rows} rows, expected at least {dataset.min_rows}")
    if problems:
        raise SchemaDriftError(f"{dataset.dataset_id}: " + "; ".join(problems))
    return {
        "dataset_id": dataset.dataset_id,
        "title": default.get("title"),
        "licence": licence,
        "licence_url": default.get("license_url"),
        "portal_rows": rows,
        "portal_modified": default.get("modified"),
        "portal_data_processed": default.get("data_processed"),
        "fields_on_portal": sorted(actual),
        "fields_taken": sorted(dataset.fields),
    }


def read_metadata(path: Path) -> dict:
    return json.loads(path.read_text())


_EXPECTED_PARQUET = {
    "department": "VARCHAR",
    "service_request_type": "VARCHAR",
    "status": "VARCHAR",
    "closure_reason": "VARCHAR",
    "service_request_open_timestamp": "TIMESTAMP WITH TIME ZONE",
    "service_request_close_date": "DATE",
    "last_modified_timestamp": "TIMESTAMP WITH TIME ZONE",
    "local_area": "VARCHAR",
    "channel": "VARCHAR",
}


def check_requests_file(con: duckdb.DuckDBPyConnection, path: Path, dataset: PortalDataset, portal_rows: int) -> int:
    """Check one downloaded export of service requests. Returns its row count."""
    problems: list[str] = []
    columns = {r[0]: r[1] for r in con.execute("describe select * from read_parquet(?)", [str(path)]).fetchall()}
    for name, expected in _EXPECTED_PARQUET.items():
        if name not in columns:
            problems.append(f"column '{name}' is missing from the export")
        elif columns[name] != expected:
            problems.append(f"column '{name}' is {columns[name]}, expected {expected}")
    extra = sorted(set(columns) - set(_EXPECTED_PARQUET))
    if extra:
        # A column that was not asked for means `select` was ignored, and it could be an address.
        problems.append(f"unexpected columns in the export: {', '.join(extra)}")
    if problems:
        raise SchemaDriftError(f"{dataset.dataset_id}: " + "; ".join(problems))

    rows, no_time, no_type = con.execute(
        "select count(*), count(*) filter (service_request_open_timestamp is null),"
        " count(*) filter (service_request_type is null) from read_parquet(?)",
        [str(path)],
    ).fetchone()
    if rows < dataset.min_rows:
        problems.append(f"{rows} rows in the export, expected at least {dataset.min_rows}")
    if portal_rows and abs(rows - portal_rows) > 0.01 * portal_rows:
        problems.append(f"{rows} rows in the export but the portal reports {portal_rows}")
    if no_time or no_type:
        problems.append(f"{no_time} rows without an open timestamp, {no_type} without a type")
    unknown = [
        r[0]
        for r in con.execute(
            "select distinct local_area from read_parquet(?) where local_area is not null", [str(path)]
        ).fetchall()
        if r[0] not in LOCAL_AREAS
    ]
    if unknown:
        problems.append(f"local areas not in the list of 22: {sorted(unknown)}")
    if problems:
        raise SchemaDriftError(f"{dataset.dataset_id}: " + "; ".join(problems))
    return rows


def check_watched_types(con: duckdb.DuckDBPyConnection, table: str = "requests", days: int = 90) -> None:
    """Every watched type must have received a request in the newest `days` of data.

    A renamed or retired type would otherwise show up as a category falling to zero,
    which looks like a finding.
    """
    watched = [t for c in CATEGORIES if c.watched for t in c.types]
    rows = dict(
        con.execute(
            f"select type, count(*) from {table} where opened_local >= "
            f"(select max(opened_local) from {table}) - to_days(?) group by 1",
            [days],
        ).fetchall()
    )
    silent = [t for t in watched if rows.get(t, 0) == 0]
    if silent:
        raise SchemaDriftError(
            f"no request in the newest {days} days for: {silent}. The city may have renamed or "
            "retired the type. Check the portal before changing categories.py."
        )
