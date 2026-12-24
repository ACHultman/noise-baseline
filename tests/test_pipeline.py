"""The pipeline on recorded fixtures: what it writes, and how it fails when a source drifts."""

from __future__ import annotations

import io
import json

import duckdb
import pytest

from noise_baseline import aggregate, pipeline, report, sources, validate
from noise_baseline.categories import MIN_CELL

from .conftest import FIXTURES


def test_writes_every_table_and_the_manifest_matches_the_files(fixture_run):
    data = fixture_run["root"] / "site" / "data"
    manifest = json.loads((data / "manifest.json").read_text())
    assert [t["name"] for t in manifest["tables"]] == [t.name for t in aggregate.TABLES]
    con = duckdb.connect()
    for entry in manifest["tables"]:
        path = data / entry["file"]
        assert path.stat().st_size == entry["bytes"]
        assert aggregate.sha256_file(path) == entry["sha256"]
        assert con.execute(f"select count(*) from '{path}'").fetchone()[0] == entry["rows"]
        columns = [r[0] for r in con.execute(f"describe select * from '{path}'").fetchall()]
        assert columns == [c["name"] for c in entry["columns"]]


def test_provenance_names_every_source_with_checksum_date_and_licence(fixture_run):
    manifest = fixture_run["manifest"]
    city = [s for s in manifest["sources"] if s["publisher"] == "City of Vancouver"]
    assert {s["key"] for s in city} == set(sources.DATASETS)
    for s in city:
        assert s["url"].startswith("https://opendata.vancouver.ca/api/explore/v2.1/catalog/datasets/")
        assert len(s["sha256"]) == 64 and s["bytes"] > 0 and s["retrieved_at"].endswith("Z")
        assert s["licence"] == "Open Government Licence - Vancouver"
    assert manifest["attribution"][0] == "Contains information licensed under the Open Government Licence – Vancouver."


def test_address_and_coordinates_are_never_requested(fixture_run):
    urls = [url for url, _ in fixture_run["portal"].calls]
    exports = [u for u in urls if "/exports/" in u]
    assert len(exports) == 5
    for url in exports:
        assert "select=" in url
        for column in ("address", "latitude", "longitude", "geo_point", "businessname", "applicant", "contractor", "house", "street", "postalcode"):
            assert column not in url.lower(), url
    by_key = {s["key"]: s for s in fixture_run["manifest"]["sources"]}
    assert {"address", "latitude", "longitude", "geom"} <= set(by_key["requests_current"]["fields_not_taken"])
    assert by_key["licences"]["aggregated_by_portal"] and by_key["permits"]["aggregated_by_portal"]


def test_minimum_cell_rule_holds_in_every_published_file(fixture_run):
    data = fixture_run["root"] / "site" / "data"
    con = duckdb.connect()
    withheld = 0
    for table in aggregate.TABLES:
        for column in table.counts:
            small = con.execute(f"select count(*) from '{data / (table.name + '.parquet')}' where {column} between 1 and {MIN_CELL - 1}").fetchone()[0]
            assert small == 0, f"{table.name}.{column}"
        if table.counts == ("n",):
            bad = con.execute(f"select count(*) from '{data / (table.name + '.parquet')}' where suppressed <> (n is null)").fetchone()[0]
            assert bad == 0, table.name
            withheld += con.execute(f"select count(*) from '{data / (table.name + '.parquet')}' where suppressed").fetchone()[0]
    # The samples are thin, so the rule must have had work to do. Otherwise this test proves nothing.
    assert withheld > 1000


def _suppress(rows, table_name, min_cell=MIN_CELL):
    table = aggregate.TABLES_BY_NAME[table_name]
    con = duckdb.connect()
    keys = [c for c in table.columns if c not in ("n", "suppressed")]
    con.execute(f"create table full_{table_name}({', '.join(k + ' varchar' for k in keys)}, n integer)")
    con.executemany(f"insert into full_{table_name} values ({', '.join('?' for _ in range(len(keys) + 1))})", rows)
    aggregate.suppress(con, table, min_cell)
    return con.execute(f"select {', '.join(keys)}, n, suppressed from pub_{table_name} order by all").fetchall()


def test_small_counts_are_withheld_and_zero_rows_dropped():
    out = _suppress([("noise", "Kitsilano", "2020", 9), ("noise", "Kitsilano", "2021", 10), ("noise", "Kitsilano", "2022", 1), ("noise", "Kitsilano", "2023", 0)], "area_year")
    assert out == [("noise", "Kitsilano", "2020", None, True), ("noise", "Kitsilano", "2021", 10, False), ("noise", "Kitsilano", "2022", None, True)]


def test_a_lone_withheld_cell_takes_its_smallest_neighbour_with_it():
    rows = [("noise", "Oakridge", "2020", "night", 3), ("noise", "Oakridge", "2020", "morning", 40), ("noise", "Oakridge", "2020", "afternoon", 25), ("noise", "Oakridge", "2020", "evening", 30)]
    out = {r[3]: (r[4], r[5]) for r in _suppress(rows, "area_year_daypart")}
    # 3 could be recovered as the year total minus the other three, so 25 goes too.
    assert out == {"night": (None, True), "afternoon": (None, True), "morning": (40, False), "evening": (30, False)}
    two = rows[:1] + [("noise", "Oakridge", "2020", "morning", 4)] + rows[2:]
    out = {r[3]: (r[4], r[5]) for r in _suppress(two, "area_year_daypart")}
    assert out == {"night": (None, True), "morning": (None, True), "afternoon": (25, False), "evening": (30, False)}
    none = [(*r[:4], 50) for r in rows]
    assert all(not r[5] for r in _suppress(none, "area_year_daypart"))


def test_publish_refuses_to_write_a_small_count(tmp_path, monkeypatch):
    con = duckdb.connect()
    for table in aggregate.TABLES:
        cols = ", ".join(f"{n} {t}" for n, (t, _) in table.columns.items() if n != "suppressed")
        con.execute(f"create table full_{table.name}({cols})")
    con.execute("insert into full_area_year values ('noise', 'Kitsilano', 2020, 4)")
    # Break the rule on purpose: the separate check on the way out must catch it.
    real = aggregate.suppress

    def broken(con, table, min_cell=MIN_CELL):
        name = real(con, table, min_cell)
        if table.name == "area_year":
            con.execute("update pub_area_year set n = 4, suppressed = false")
        return name

    monkeypatch.setattr(aggregate, "suppress", broken)
    with pytest.raises(RuntimeError, match="below the minimum cell size"):
        aggregate.publish(con, tmp_path)


def _meta(name):
    return json.loads((FIXTURES / "portal" / name).read_text())


def test_drift_missing_field_stops_before_any_export_is_requested(portal, fetcher, small_datasets, tmp_path):
    meta = _meta("requests_current.dataset.json")
    meta["fields"] = [f for f in meta["fields"] if f["name"] != "local_area"]
    portal.overrides["requests_current.dataset.json"] = (200, json.dumps(meta).encode())
    with pytest.raises(validate.SchemaDriftError, match="field 'local_area' is missing"):
        pipeline.run(tmp_path, fetcher)
    assert not any("/exports/" in url for url, _ in portal.calls)
    assert not (tmp_path / "site" / "data").exists()


def test_drift_changed_type_licence_or_row_count(small_datasets):
    dataset = sources.DATASETS["requests_current"]
    meta = _meta("requests_current.dataset.json")
    next(f for f in meta["fields"] if f["name"] == "service_request_open_timestamp")["type"] = "text"
    with pytest.raises(validate.SchemaDriftError, match="is text, expected datetime"):
        validate.check_metadata(dataset, meta)
    meta = _meta("requests_current.dataset.json")
    meta["metas"]["default"]["license"] = "Some Other Licence"
    with pytest.raises(validate.SchemaDriftError, match="licence is 'Some Other Licence'"):
        validate.check_metadata(dataset, meta)
    meta = _meta("requests_current.dataset.json")
    meta["metas"]["default"]["records_count"] = 12
    with pytest.raises(validate.SchemaDriftError, match="12 rows, expected at least"):
        validate.check_metadata(dataset, meta)


def _rewrite(sql: str, name: str = "requests_current.parquet") -> bytes:
    con = duckdb.connect()
    target = io.BytesIO()
    path = FIXTURES / "portal" / name
    tmp = path.parent / "_rewrite.parquet"
    try:
        con.execute(f"copy ({sql.format(src=path)}) to '{tmp}' (format parquet)")
        target.write(tmp.read_bytes())
    finally:
        tmp.unlink(missing_ok=True)
    return target.getvalue()


def test_drift_an_address_column_in_the_export_stops_the_run(portal, fetcher, small_datasets, tmp_path):
    portal.overrides["requests_current.parquet"] = (200, _rewrite("select *, '123 Main St' as address from '{src}'"))
    with pytest.raises(validate.SchemaDriftError, match="unexpected columns in the export: address"):
        pipeline.run(tmp_path, fetcher)
    assert not (tmp_path / "site" / "data").exists()


def test_drift_an_unknown_local_area_stops_the_run(portal, fetcher, small_datasets, tmp_path):
    portal.overrides["requests_current.parquet"] = (200, _rewrite("select * replace (replace(local_area, 'Kitsilano', 'Kits') as local_area) from '{src}'"))
    with pytest.raises(validate.SchemaDriftError, match=r"local areas not in the list of 22: \['Kits'\]"):
        pipeline.run(tmp_path, fetcher)


def test_drift_a_renamed_noise_type_stops_the_run(portal, fetcher, small_datasets, tmp_path):
    sql = "select * replace (replace(service_request_type, 'Noise on Private Property Case', 'Noise Complaint Case') as service_request_type) from '{src}'"
    portal.overrides["requests_current.parquet"] = (200, _rewrite(sql))
    with pytest.raises(validate.SchemaDriftError, match="renamed or retired"):
        pipeline.run(tmp_path, fetcher)
    assert not (tmp_path / "site" / "data").exists()


def test_drift_a_changed_column_type_in_the_export(portal, fetcher, small_datasets, tmp_path):
    portal.overrides["requests_current.parquet"] = (200, _rewrite("select * replace (service_request_open_timestamp::varchar as service_request_open_timestamp) from '{src}'"))
    with pytest.raises(validate.SchemaDriftError, match="service_request_open_timestamp' is VARCHAR"):
        pipeline.run(tmp_path, fetcher)


def test_drift_in_the_small_sources(small_datasets, tmp_path):
    con = duckdb.connect()
    bad = tmp_path / "permits.csv"
    bad.write_text("issueyear,geolocalarea,typeofwork,n\n2020,Kitsilano,New Building,5\n2020,Narnia,Demolition / Deconstruction,5\n")
    with pytest.raises(validate.SchemaDriftError, match="'Narnia' is not one of the 22"):
        aggregate.load_permits(con, bad)
    bad.write_text("issueyear,geolocalarea,typeofwork,n\n2020,Kitsilano,Addition / Alteration,5\n")
    with pytest.raises(validate.SchemaDriftError, match="no longer present"):
        aggregate.load_permits(con, bad)
    bad.write_text("year,area\n2020,Kitsilano\n")
    with pytest.raises(validate.SchemaDriftError, match="expected columns"):
        aggregate.load_permits(con, bad)
    census = json.loads((FIXTURES / "census.json").read_text())
    with pytest.raises(validate.SchemaDriftError, match="no licences for folder year 31"):
        aggregate.load_area_facts(con, census, FIXTURES / "portal" / "licences.csv", 2031)


def test_times_are_vancouver_wall_clock(fixture_run):
    con = duckdb.connect()
    path = fixture_run["root"] / "data" / "build" / "requests.parquet"
    raw = FIXTURES / "portal" / "requests_archive.parquet"
    # A request opened at 2015-07-02 06:30 UTC was opened at 23:30 on 1 July in Vancouver: night, and the day before.
    utc_hour, local_hour = con.execute(
        f"select hour(service_request_open_timestamp at time zone 'UTC'), hour(service_request_open_timestamp at time zone 'America/Vancouver') from '{raw}'"
        " where service_request_open_timestamp between '2015-07-01 00:00:00+00' and '2015-07-31 00:00:00+00' limit 1"
    ).fetchone()
    assert (utc_hour - local_hour) % 24 == 7
    hours = dict(con.execute(f"select daypart, min(hour) || '-' || max(hour) from '{path}' where daypart <> 'night' group by 1").fetchall())
    assert hours == {"morning": "7-11", "afternoon": "12-16", "evening": "17-21"}
    assert con.execute(f"select count(*) from '{path}' where daypart = 'night' and hour between 7 and 21").fetchone()[0] == 0


def test_the_row_level_table_is_not_published(fixture_run):
    published = {p.name for p in (fixture_run["root"] / "site" / "data").iterdir()}
    assert "requests.parquet" not in published
    assert published == {f"{t.name}.parquet" for t in aggregate.TABLES} | {"manifest.json", "findings.json", "areas.json"}


def test_data_dictionary_is_generated_from_the_manifest(fixture_run):
    text = (fixture_run["root"] / "docs" / "data-dictionary.md").read_text()
    assert text == aggregate.data_dictionary(fixture_run["manifest"]["tables"])
    for table in aggregate.TABLES:
        assert f"`{table.name}.parquet`" in text


def test_report_renders_from_fixture_findings_with_nothing_left_over(fixture_run):
    text = (fixture_run["root"] / "REPORT.md").read_text()
    assert "{{" not in text and "[[" not in text and "nan" not in text.lower().split()
    page = (fixture_run["root"] / "site" / "report.html").read_text()
    assert "{{" not in page and "[[" not in page and page.count("<svg") == 3
    assert report.README_START in (fixture_run["root"] / "README.md").read_text()


def test_a_run_with_fewer_requests_than_the_last_one_replaces_nothing(portal, fetcher, small_datasets, tmp_path):
    data = tmp_path / "site" / "data"
    data.mkdir(parents=True)
    (data / "manifest.json").write_text(json.dumps({"requests": {"rows": 10_000_000}}))
    (data / "area_year.parquet").write_bytes(b"last good")
    with pytest.raises(validate.SchemaDriftError, match="Nothing was replaced"):
        pipeline.run(tmp_path, fetcher)
    assert (data / "area_year.parquet").read_bytes() == b"last good"
    assert json.loads((data / "manifest.json").read_text()) == {"requests": {"rows": 10_000_000}}


def test_the_command_line_reports_drift_and_exits_2(portal, small_datasets, tmp_path, monkeypatch, capsys):
    from noise_baseline import cli

    (tmp_path / "pyproject.toml").write_text("")
    meta = _meta("areas.dataset.json")
    meta["metas"]["default"]["license"] = None
    portal.overrides["areas.dataset.json"] = (200, json.dumps(meta).encode())
    monkeypatch.setattr(cli, "Fetcher", lambda cache, refresh=False: __import__("noise_baseline.fetch").fetch.Fetcher(cache, transport=portal, delay_s=0))
    assert cli.main(["all", "--root", str(tmp_path)]) == 2
    assert "stopped: SchemaDriftError: local-area-boundary: licence is None" in capsys.readouterr().err
    assert not (tmp_path / "site").exists()
