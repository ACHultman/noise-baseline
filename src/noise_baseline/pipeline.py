"""The whole run, in order. One function, so a test can drive it with recorded responses."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

from . import aggregate, analysis, census, geo, normalise, report, validate
from .categories import (
    CATEGORIES,
    CHANNEL_KEYS,
    DAYPARTS,
    ERAS,
    MIN_CELL,
    OTHER,
    UNKNOWN_AREA,
)
from .fetch import Fetcher
from .sources import (
    CITY_ATTRIBUTION,
    CITY_LICENCE,
    CITY_LICENCE_URL,
    DATASETS,
    LOCAL_AREAS,
    REQUEST_FIELDS_NOT_TAKEN,
    STATCAN_ATTRIBUTION,
    STATCAN_LICENCE,
    STATCAN_LICENCE_URL,
)


def log(message: str) -> None:
    print(message, flush=True)


def fetch_portal(fetcher: Fetcher) -> dict[str, dict]:
    """Check each dataset's metadata, then download it. Returns facts and file paths by key."""
    out: dict[str, dict] = {}
    for key, dataset in DATASETS.items():
        meta_file = fetcher.get(f"portal/{key}.dataset.json", dataset.meta_url)
        facts = validate.check_metadata(dataset, validate.read_metadata(meta_file.path))
        data_file = fetcher.get(f"portal/{key}.{dataset.export_format}", dataset.export_url, dataset.params)
        log(f"  {dataset.dataset_id}: {data_file.size:,} bytes{' (cached)' if data_file.from_cache else ''}")
        out[key] = {**facts, **data_file.provenance(), "path": data_file.path, "page": dataset.page_url}
    return out


def load_census(root: Path, fetcher: Fetcher, areas_path: Path, refresh: bool) -> dict:
    """The 2021 census figures by local area. Built once, then read from the committed copy.

    The 2021 Census does not change, so there is no reason to ask Statistics Canada for the same
    thousand small-area profiles on every run. `--refresh-census` rebuilds the copy.
    """
    reference = root / "data" / "reference" / "census_2021.json"
    if reference.exists() and not refresh:
        return json.loads(reference.read_text())
    result = census.build_census(fetcher, areas_path)
    reference.parent.mkdir(parents=True, exist_ok=True)
    reference.write_text(json.dumps(result, indent=1) + "\n")
    return result


def run(root: Path, fetcher: Fetcher, *, site_dir: Path | None = None, write_docs: bool = True, refresh_census: bool = False) -> dict:
    """Run everything. Writes into `root/data/build`, `site_dir/data` and, if asked, the docs."""
    site_dir = site_dir or root / "site"
    out_dir = site_dir / "data"
    build_dir = root / "data" / "build"
    build_dir.mkdir(parents=True, exist_ok=True)

    log("1/6 sources")
    portal = fetch_portal(fetcher)

    log("2/6 normalise")
    con = normalise.connect()
    exports = [portal["requests_current"]["path"], portal["requests_archive"]["path"]]
    for key in ("requests_current", "requests_archive"):
        portal[key]["rows"] = validate.check_requests_file(con, portal[key]["path"], DATASETS[key], portal[key]["portal_rows"])
    facts = normalise.build_requests(con, exports)
    validate.check_watched_types(con)
    normalise.write_requests(con, build_dir / "requests.parquet")
    log(f"  {facts['rows']:,} requests, through {facts['data_through']}")

    log("3/6 census and other area facts")
    census_result = load_census(root, fetcher, portal["areas"]["path"], refresh_census)
    permit_facts = aggregate.load_permits(con, portal["permits"]["path"])
    licence_facts = aggregate.load_area_facts(con, census_result, portal["licences"]["path"], facts["last_complete_year"])
    areas = geo.build_areas(portal["areas"]["path"])

    log("4/6 aggregate and analyse")
    aggregate.build(con)
    findings = analysis.analyse(con, facts=facts, census_check=census_result["check"], neighbours=areas["neighbours"])
    findings["figure_data"] = report.figure_data(con)

    log("5/6 publish")
    # Requests only accumulate. Fewer than last time means a broken export, not a quieter city.
    previous = out_dir / "manifest.json"
    if previous.exists():
        before = json.loads(previous.read_text())["requests"]["rows"]
        if facts["rows"] < 0.98 * before:
            raise validate.SchemaDriftError(
                f"{facts['rows']:,} requests, but the last published run had {before:,}. Nothing was replaced."
            )
    # Clear old tables first so a renamed table cannot linger in the published folder.
    out_dir.mkdir(parents=True, exist_ok=True)
    for old in out_dir.glob("*.parquet"):
        old.unlink()
    tables = aggregate.publish(con, out_dir)
    (out_dir / "areas.json").write_text(json.dumps(areas, separators=(",", ":")) + "\n")
    sources = []
    for key, dataset in DATASETS.items():
        p = portal[key]
        sources.append(
            {
                "key": key,
                "title": p["title"],
                "publisher": "City of Vancouver",
                "page": p["page"],
                "url": p["url"],
                "licence": CITY_LICENCE,
                "licence_url": CITY_LICENCE_URL,
                "retrieved_at": p["retrieved_at"],
                "portal_modified": p["portal_modified"],
                "portal_rows": p["portal_rows"],
                "rows_downloaded": p.get("rows"),
                "bytes": p["bytes"],
                "sha256": p["sha256"],
                "fields_taken": p["fields_taken"],
                "fields_not_taken": sorted(set(p["fields_on_portal"]) - set(p["fields_taken"])),
                "aggregated_by_portal": "group_by" in dataset.params,
            }
        )
    for i, s in enumerate(census_result["sources"]):
        sources.append(
            {
                "key": ("census_da_boundaries", "census_check_totals")[i],
                "title": ("Dissemination area boundaries, 2021 Census", "Census Profile, 2021: Vancouver and Musqueam 2 totals")[i],
                "publisher": "Statistics Canada",
                "licence": STATCAN_LICENCE,
                "licence_url": STATCAN_LICENCE_URL,
                **s,
            }
        )
    sources.append(
        {
            "key": "census_da_profiles",
            "title": "Census Profile, 2021, by dissemination area",
            "publisher": "Statistics Canada",
            "licence": STATCAN_LICENCE,
            "licence_url": STATCAN_LICENCE_URL,
            "requests": census_result["profile_requests"],
            "dissemination_areas": census_result["check"]["das_assigned"],
        }
    )
    manifest = {
        "generated_at": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "data_through": facts["data_through"],
        "last_complete_year": facts["last_complete_year"],
        "min_cell": MIN_CELL,
        "attribution": [CITY_ATTRIBUTION, STATCAN_ATTRIBUTION],
        "requests": facts,
        "request_fields_never_downloaded": list(REQUEST_FIELDS_NOT_TAKEN),
        "permits": permit_facts,
        "licences": licence_facts,
        "census_check": census_result["check"],
        "categories": [{"key": c.key, "label": c.label, "types": list(c.types), "note": c.note} for c in (*CATEGORIES, OTHER)],
        "channels": list(CHANNEL_KEYS),
        "dayparts": [{"key": k, "label": label, "hours": list(hours)} for k, label, hours in DAYPARTS],
        "eras": [{"key": k, "label": label} for k, label, _, _ in ERAS],
        "areas": [*LOCAL_AREAS, UNKNOWN_AREA],
        "tables": tables,
        "sources": sources,
    }
    aggregate.write_manifest(out_dir / "manifest.json", manifest)
    (out_dir / "findings.json").write_text(json.dumps(findings, indent=1, ensure_ascii=False) + "\n")

    log("6/6 report")
    if write_docs:
        (root / "docs").mkdir(exist_ok=True)
        (root / "docs" / "data-dictionary.md").write_text(aggregate.data_dictionary(tables))
        report.render_all(root, site_dir, findings, manifest)
    total = sum(t["bytes"] for t in tables)
    log(f"done: {len(tables)} tables, {total:,} bytes of Parquet, {fetcher.requests_made} requests made")
    return {"manifest": manifest, "findings": findings}
