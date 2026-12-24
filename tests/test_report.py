"""The words and the numbers cannot drift apart: these tests are what enforces it."""

from __future__ import annotations

import json
import re
from importlib import resources
from pathlib import Path

import duckdb
import pytest

from noise_baseline import aggregate, pipeline, report
from noise_baseline.categories import MIN_CELL
from noise_baseline.fetch import Fetcher

ROOT = Path(__file__).parent.parent
DATA = ROOT / "site" / "data"

# Figures a template may state itself: names, clock times, fixed dates of events described in the
# prose, and the design's own constants. Every statistic has to come through a placeholder.
ALLOWED = {
    "3-1-1",
    "2009", "2016", "2017", "2018", "2019", "2020", "2021", "2022", "2023", "2024",  # years named as events
    "22",  # local areas
    "07:00", "22:00", "02:00", "08:00",
    "95",  # 95% interval
    "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11",  # section and list numbers, "1" as the null rate ratio
    "25",  # the census long form's 25% sample
    "1,000",  # per 1,000
    "100",
}


def _templates() -> dict[str, str]:
    base = resources.files("noise_baseline").joinpath("templates")
    return {name: base.joinpath(name).read_text() for name in ("report.md.tmpl", "readme-findings.md.tmpl")}


def _stated_numbers(template: str) -> set[str]:
    text = report.PLACEHOLDER.sub(" ", template)
    text = re.sub(r"\{\{ table:\w+ \}\}|\[\[figure:\w+\]\]", " ", text)
    text = re.sub(r"https?://\S+|`[^`]*`", " ", text)
    return set(re.findall(r"\d[\d,.:-]*\d|\d", text))


@pytest.mark.parametrize("name", ["report.md.tmpl", "readme-findings.md.tmpl"])
def test_templates_state_no_statistics_of_their_own(name):
    stray = _stated_numbers(_templates()[name]) - ALLOWED
    assert stray == set(), f"numbers typed into {name}: {sorted(stray)}"


def _committed():
    return json.loads((DATA / "findings.json").read_text()), json.loads((DATA / "manifest.json").read_text())


def test_committed_report_is_exactly_what_the_findings_render_to():
    findings, manifest = _committed()
    assert (ROOT / "REPORT.md").read_text() == report.render_markdown(findings, manifest)
    assert (ROOT / "site" / "report.html").read_text() == report.render_html(findings, manifest)


def test_readme_findings_block_is_rendered_not_typed():
    findings, manifest = _committed()
    readme = (ROOT / "README.md").read_text()
    assert report.update_readme(readme, report.readme_block(findings, manifest)) == readme
    block = readme[readme.index(report.README_START) : readme.index(report.README_END)]
    assert f"{findings['channel']['noise_2019']:,}" in block


def test_headline_numbers_in_the_text_come_from_the_findings():
    findings, manifest = _committed()
    text = (ROOT / "REPORT.md").read_text()
    c, h, m, a = findings["channel"], findings["hours"], findings["models"], findings["areas"]
    for expected in (
        f"There were {c['noise_2016']:,} noise requests in 2016 and {c['noise_2019']:,} in 2019",
        f"fell {abs(c['phone_email_change_2016_2019']) * 100:.0f}%",
        f"Online, {h['online_night_share'] * 100:.0f}% are",
        f"{a['top_rate']['area']} has the most per resident",
        f"rate ratio of {m['within_permits']['irr']:.2f}",
        f"Data through {findings['data_through']}",
    ):
        assert expected in text, expected


def test_committed_data_dictionary_matches_the_committed_manifest():
    _, manifest = _committed()
    assert (ROOT / "docs" / "data-dictionary.md").read_text() == aggregate.data_dictionary(manifest["tables"])


def test_committed_files_match_their_manifest_and_hold_no_small_counts():
    _, manifest = _committed()
    assert manifest["min_cell"] == MIN_CELL
    con = duckdb.connect()
    for entry in manifest["tables"]:
        path = DATA / entry["file"]
        assert aggregate.sha256_file(path) == entry["sha256"], entry["file"]
        table = aggregate.TABLES_BY_NAME[entry["name"]]
        for column in table.counts:
            assert con.execute(f"select count(*) from '{path}' where {column} between 1 and {MIN_CELL - 1}").fetchone()[0] == 0
    assert {p.name for p in DATA.glob("*.parquet")} == {e["file"] for e in manifest["tables"]}


def test_findings_hold_no_small_counts_by_area():
    findings, _ = _committed()
    for row in findings["areas"]["rows"]:
        assert row["noise"] >= MIN_CELL
    for row in findings["models"]["observed_over_expected"]:
        assert row["observed"] >= MIN_CELL


def test_findings_hold_no_small_counts_city_wide_either():
    findings, _ = _committed()
    small = range(1, MIN_CELL)
    for year in findings["yearly"]:
        for key, value in year.items():
            if key not in ("year", "complete") and isinstance(value, int):
                assert value not in small, (year["year"], key)
        for key in ("noise_night", "noise_no_area"):
            assert (year[key] is None) == (year[key + "_share"] is None)
    figures = findings["figure_data"]
    counts = figures["hours_phone"] + figures["hours_online"]
    counts += [m[k] for m in figures["type_months"] for k in ("general", "construction")]
    assert not [n for n in counts if n in small]
    channel = findings["channel"]
    assert all(v not in small for k, v in channel.items() if isinstance(v, int))
    assert "fewer than 10 noise requests were opened between 22:00 and 07:00" in (ROOT / "REPORT.md").read_text()


def test_format_filters():
    f = report.FORMATS
    assert f["int"](12345.4) == "12,345" and f["int"](None) == "fewer than 10"
    assert f["apct"](-0.3605) == "36%" and f["pct1"](0.0083) == "0.8%"
    assert f["month"]("2017-07") == "July 2017"
    assert f["hour"](9) == "09:00" and f["hourend"](21) == "22:00"
    assert [f["ordinal"](n) for n in (1, 2, 3, 8, 11, 12, 13, 21, 22)] == ["1st", "2nd", "3rd", "8th", "11th", "12th", "13th", "21st", "22nd"]
    assert f["ratio_pct"](1.563) == "56%" and f["p"](0.0001) == "below 0.001"
    with pytest.raises(KeyError):
        report.fill("{{ a | nope }}", {"a": 1})
    with pytest.raises(KeyError):
        report.fill("{{ missing.key }}", {})


@pytest.mark.skipif(not (ROOT / "data" / "raw" / "portal" / "requests_archive.parquet").exists(), reason="needs the downloaded sources in data/raw")
def test_findings_regenerate_from_the_cached_downloads(tmp_path):
    """Re-run the whole pipeline from the cached downloads, with the network cut, and compare."""

    def no_network(url, headers):
        raise AssertionError(f"the cache was not used for {url}")

    result = pipeline.run(ROOT, Fetcher(ROOT / "data" / "raw", transport=no_network), site_dir=tmp_path / "site", write_docs=False)
    findings, manifest = _committed()
    assert result["findings"] == findings
    # Compared by content. The committed files may have been written on another machine.
    digests = {t["name"]: t["rows_sha256"] for t in result["manifest"]["tables"]}
    con = duckdb.connect()
    for entry in manifest["tables"]:
        assert aggregate.rows_digest(con, f"'{DATA / entry['file']}'") == entry["rows_sha256"] == digests[entry["name"]], entry["name"]
