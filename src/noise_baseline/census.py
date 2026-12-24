"""Population, dwellings, housing type and tenure for each of the 22 local areas.

The city publishes a custom census profile by local area, but only as files on a
host that refuses scripts, so this pipeline does not use it. It builds the same
quantities from Statistics Canada's own services instead:

1. Dissemination area (DA) boundaries, 2021, from the cartographic boundary service.
2. Each DA is given to the local area that holds most of its land. DAs mostly
   nest inside local areas; the ones that do not are counted and reported.
3. Census Profile counts for those DAs from the Census Profile web service, summed.

These are sums of small-area counts that Statistics Canada rounds at random to a
multiple of five (and, for tenure, estimates from a 25% sample), so they differ
a little from the city's own tabulation. `check` in the result says by how much
the total differs from the published figure for the city.
"""

from __future__ import annotations

import csv
import io
import json
from pathlib import Path

from shapely.geometry import shape
from shapely.validation import make_valid

from .fetch import Fetcher
from .sources import (
    CENSUS_CHARACTERISTICS,
    CENSUS_CHECK_AREAS,
    CITY_BBOX,
    LOCAL_AREAS,
    STATCAN_GEO,
    STATCAN_SDMX,
)
from .validate import SchemaDriftError

BATCH = 40
# A DA with less than this share of its land in one local area is called split.
SPLIT_BELOW = 0.9
SDMX_CSV = "application/vnd.sdmx.data+csv"


def load_areas(path: Path) -> dict[str, object]:
    """Local area name to polygon, from the city's boundary file."""
    features = json.loads(path.read_text())["features"]
    areas = {f["properties"]["name"]: make_valid(shape(f["geometry"])) for f in features}
    if sorted(areas) != sorted(LOCAL_AREAS):
        raise SchemaDriftError(f"local-area-boundary: expected the 22 known names, got {sorted(areas)}")
    return areas


def assign_das(da_geojson: Path, areas: dict[str, object]) -> list[dict]:
    """Give each dissemination area to the local area holding most of its land."""
    features = json.loads(da_geojson.read_text())["features"]
    if len(features) < 900:
        raise SchemaDriftError(f"dissemination areas: only {len(features)} returned for the city's bounding box")
    out = []
    for feature in features:
        props = feature["properties"]
        if "DAUID" not in props or "DGUID" not in props:
            raise SchemaDriftError("dissemination areas: DAUID or DGUID missing")
        geom = make_valid(shape(feature["geometry"]))
        if geom.area == 0:
            continue
        best_name, best_share, inside = None, 0.0, 0.0
        for name, polygon in areas.items():
            if not geom.intersects(polygon):
                continue
            share = geom.intersection(polygon).area / geom.area
            inside += share
            if share > best_share:
                best_name, best_share = name, share
        if best_name is None or best_share < 0.5:
            continue  # mostly outside the city, or mostly outside any one area
        out.append(
            {"dauid": props["DAUID"], "dguid": props["DGUID"], "area": best_name, "share": round(best_share, 4)}
        )
    return sorted(out, key=lambda d: d["dauid"])


def _read_sdmx(path: Path) -> list[dict]:
    rows = list(csv.DictReader(io.StringIO(path.read_text(encoding="utf-8-sig"))))
    for column in ("REF_AREA", "CHARACTERISTIC", "OBS_VALUE"):
        if rows and column not in rows[0]:
            raise SchemaDriftError(f"census profile: column {column} missing from the response")
    return rows


def fetch_profiles(fetcher: Fetcher, das: list[dict]) -> dict[str, dict[str, float]]:
    """Census Profile counts for each DA, keyed by DGUID then by our column name."""
    chars = "+".join(str(c) for c in CENSUS_CHARACTERISTICS)
    result: dict[str, dict[str, float]] = {}
    for start in range(0, len(das), BATCH):
        batch = das[start : start + BATCH]
        key = "+".join(d["dguid"] for d in batch)
        fetched = fetcher.get(
            f"statcan/da-profile-{start // BATCH:03d}.csv",
            f"{STATCAN_SDMX}/data/STC_CP,DF_DA/A5.{key}.1.{chars}.1",
            accept=SDMX_CSV,
        )
        for row in _read_sdmx(fetched.path):
            name = CENSUS_CHARACTERISTICS.get(int(row["CHARACTERISTIC"]))
            if name is None or row["OBS_VALUE"] == "":
                continue
            result.setdefault(row["REF_AREA"], {})[name] = float(row["OBS_VALUE"])
    return result


def build_census(fetcher: Fetcher, areas_path: Path) -> dict:
    areas = load_areas(areas_path)
    west, south, east, north = CITY_BBOX
    da_file = fetcher.get(
        "statcan/da-boundaries.geojson",
        f"{STATCAN_GEO}/12/query",
        {
            "where": "DAUID LIKE '5915%'",
            "geometry": f"{west},{south},{east},{north}",
            "geometryType": "esriGeometryEnvelope",
            "inSR": "4326",
            "spatialRel": "esriSpatialRelIntersects",
            "outFields": "DAUID,DGUID,LANDAREA",
            "outSR": "4326",
            "geometryPrecision": "5",
            "f": "geojson",
        },
    )
    if json.loads(da_file.path.read_text()).get("exceededTransferLimit"):
        raise SchemaDriftError("dissemination areas: the boundary service truncated the response")
    das = assign_das(da_file.path, areas)
    profiles = fetch_profiles(fetcher, das)

    columns = list(CENSUS_CHARACTERISTICS.values())
    totals = {name: dict.fromkeys(columns, 0.0) | {"das": 0, "das_split": 0, "population_in_split_das": 0.0} for name in LOCAL_AREAS}
    missing = 0
    for da in das:
        profile = profiles.get(da["dguid"])
        if profile is None or "population" not in profile:
            missing += 1
            continue
        bucket = totals[da["area"]]
        bucket["das"] += 1
        for column in columns:
            bucket[column] += profile.get(column, 0.0)
        if da["share"] < SPLIT_BELOW:
            bucket["das_split"] += 1
            bucket["population_in_split_das"] += profile["population"]
    if missing > 0.02 * len(das):
        raise SchemaDriftError(f"census profile: {missing} of {len(das)} dissemination areas have no population")

    check_file = fetcher.get(
        "statcan/csd-check.csv",
        f"{STATCAN_SDMX}/data/STC_CP,DF_CSD/A5.{'+'.join(CENSUS_CHECK_AREAS)}.1.1+5.1",
        accept=SDMX_CSV,
    )
    published = {
        (CENSUS_CHECK_AREAS[r["REF_AREA"]], int(r["CHARACTERISTIC"])): float(r["OBS_VALUE"])
        for r in _read_sdmx(check_file.path)
    }
    published_population = published[("Vancouver CSD", 1)] + published[("Musqueam 2", 1)]
    built_population = sum(t["population"] for t in totals.values())
    difference = built_population / published_population - 1
    if abs(difference) > 0.02:
        raise SchemaDriftError(
            f"census: the 22 areas sum to {built_population:.0f} people but Vancouver plus Musqueam 2 is "
            f"{published_population:.0f} ({difference:+.1%}). The DA assignment is wrong."
        )

    rows = []
    for name in LOCAL_AREAS:
        t = totals[name]
        # Apartment buildings only. "Apartment or flat in a duplex" is mostly houses with a suite.
        apartments = t["apartment_under_5"] + t["apartment_5_plus"]
        rows.append(
            {
                "area": name,
                "population": int(t["population"]),
                "dwellings_occupied": int(t["dwellings_occupied"]),
                "renter_share": round(t["renter"] / t["tenure_total"], 4) if t["tenure_total"] else None,
                "apartment_share": round(apartments / t["structure_total"], 4) if t["structure_total"] else None,
                "duplex_share": round(t["duplex_apartment"] / t["structure_total"], 4) if t["structure_total"] else None,
                "highrise_share": round(t["apartment_5_plus"] / t["structure_total"], 4) if t["structure_total"] else None,
                "single_detached_share": round(t["single_detached"] / t["structure_total"], 4) if t["structure_total"] else None,
                "das": t["das"],
                "das_split": t["das_split"],
                "population_in_split_das": int(t["population_in_split_das"]),
            }
        )
    return {
        "areas": rows,
        "check": {
            "das_assigned": len(das),
            "das_without_profile": missing,
            "das_split": sum(r["das_split"] for r in rows),
            "population_in_split_das": sum(r["population_in_split_das"] for r in rows),
            "population_built": int(built_population),
            "population_published_vancouver_csd": int(published[("Vancouver CSD", 1)]),
            "population_published_musqueam_2": int(published[("Musqueam 2", 1)]),
            "difference_share": round(difference, 5),
        },
        "sources": [da_file.provenance(), check_file.provenance()],
        "profile_requests": (len(das) + BATCH - 1) // BATCH,
    }
