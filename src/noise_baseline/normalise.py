"""Raw exports to one clean table of service requests.

The clean table is row-level and stays in `data/build/`, which is not committed
and not published. Only the aggregates made from it in `publish.py` leave the machine.
"""

from __future__ import annotations

from pathlib import Path

import duckdb

from .categories import CHANNEL_GROUPS, CHANNEL_OTHER, HOUR_TO_DAYPART, OTHER, TYPE_TO_CATEGORY, UNKNOWN_AREA

TIMEZONE = "America/Vancouver"


def connect() -> duckdb.DuckDBPyConnection:
    con = duckdb.connect()
    con.execute(f"set TimeZone = '{TIMEZONE}'")
    return con


def _values(pairs: dict, cast: str = "varchar") -> str:
    return ", ".join(f"('{str(k).replace(chr(39), chr(39) * 2)}'::{cast}, '{v}')" for k, v in pairs.items())


def build_requests(con: duckdb.DuckDBPyConnection, exports: list[Path]) -> dict:
    """Create the `requests` table from the downloaded exports. Returns counts for the manifest."""
    con.execute(f"create or replace temp table type_map(type, category) as values {_values(TYPE_TO_CATEGORY)}")
    con.execute(f"create or replace temp table channel_map(channel, channel_group) as values {_values(CHANNEL_GROUPS)}")
    con.execute(f"create or replace temp table daypart_map(hour, daypart) as values {_values(HOUR_TO_DAYPART, 'integer')}")
    files = ", ".join("'" + str(p).replace("'", "''") + "'" for p in exports)
    con.execute(f"create or replace temp view raw as select * from read_parquet([{files}], union_by_name = true)")
    # Timestamps arrive in UTC. Everything downstream uses Vancouver wall-clock time.
    con.execute(
        f"""
        create or replace table requests as
        with local as (
          select
            r.service_request_type as type,
            r.department,
            (r.service_request_open_timestamp at time zone '{TIMEZONE}') as opened_local,
            r.service_request_close_date as closed_date,
            r.status,
            r.closure_reason,
            r.local_area,
            r.channel
          from raw r
        )
        select
          coalesce(t.category, '{OTHER.key}') as category,
          l.type,
          l.department,
          l.opened_local,
          year(l.opened_local)::smallint as year,
          month(l.opened_local)::tinyint as month,
          isodow(l.opened_local)::tinyint as dow,
          hour(l.opened_local)::tinyint as hour,
          d.daypart,
          coalesce(l.local_area, '{UNKNOWN_AREA}') as area,
          l.channel,
          coalesce(c.channel_group, '{CHANNEL_OTHER}') as channel_group,
          l.status,
          l.closure_reason,
          l.closed_date
        from local l
        left join type_map t on t.type = l.type
        left join channel_map c on c.channel = l.channel
        join daypart_map d on d.hour = hour(l.opened_local)
        """
    )
    rows, first, last = con.execute("select count(*), min(opened_local), max(opened_local) from requests").fetchone()
    raw_rows, distinct_rows = con.execute(
        "select count(*), count(distinct (department, service_request_type, status, closure_reason,"
        " service_request_open_timestamp, service_request_close_date, last_modified_timestamp, local_area, channel))"
        " from raw"
    ).fetchone()
    if rows != raw_rows:
        raise RuntimeError(f"normalising changed the row count: {raw_rows} in, {rows} out")
    return {
        "rows": rows,
        "first_opened": first.isoformat(sep=" "),
        "last_opened": last.isoformat(sep=" "),
        "data_through": last.date().isoformat(),
        "last_complete_year": last.year - 1,
        "identical_rows": raw_rows - distinct_rows,
        "distinct_types": con.execute("select count(distinct type) from requests").fetchone()[0],
    }


def write_requests(con: duckdb.DuckDBPyConnection, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    con.execute(f"copy requests to '{path}' (format parquet, compression zstd)")
