from __future__ import annotations

import json
from pathlib import Path

import pandas as pd
import pytest
from shapely.geometry import box, mapping, shape

from noise_baseline import analysis, census, geo, validate
from noise_baseline.sources import LOCAL_AREAS

from .conftest import FIXTURES

ROOT = Path(__file__).parent.parent
AREAS = FIXTURES / "portal" / "areas.geojson"


def test_neighbours_are_symmetric_and_everyone_has_one():
    neighbours = geo.build_areas(AREAS)["neighbours"]
    assert sorted(neighbours) == sorted(LOCAL_AREAS)
    for a, others in neighbours.items():
        assert others, a
        for b in others:
            assert a in neighbours[b]
    assert "Downtown" in neighbours["West End"] and "Killarney" not in neighbours["West End"]


def test_morans_i_sees_a_pattern_that_follows_the_map_and_not_one_that_does_not():
    built = geo.build_areas(AREAS)
    # West-to-east position: neighbours are alike by construction.
    smooth = pd.Series({a["name"]: a["label"][0] for a in built["areas"]})
    result = analysis.morans_i(smooth, built["neighbours"])
    assert result["i"] > 0.5 and result["p"] < 0.01
    flat = pd.Series({name: float(len(name) % 5) for name in LOCAL_AREAS})
    assert analysis.morans_i(flat, built["neighbours"])["p"] > 0.05
    assert analysis.morans_i(smooth, built["neighbours"]) == result  # fixed seed


def _square(lon, lat, size, dauid):
    return {"type": "Feature", "properties": {"DAUID": dauid, "DGUID": "2021S0512" + dauid}, "geometry": mapping(box(lon, lat, lon + size, lat + size))}


def test_dissemination_areas_go_to_the_area_holding_most_of_their_land(tmp_path, monkeypatch):
    areas = census.load_areas(AREAS)
    kits = areas["Kitsilano"].representative_point()
    inside = _square(kits.x, kits.y, 0.001, "59150001")
    far = _square(-122.5, 49.0, 0.001, "59150002")  # outside the city: dropped
    # A square laid across the Kitsilano and Fairview boundary, mostly on one side.
    edge = areas["Kitsilano"].intersection(areas["Fairview"].buffer(0.0001)).representative_point()
    straddle = _square(edge.x - 0.0005, edge.y - 0.001, 0.002, "59150003")
    path = tmp_path / "da.geojson"
    path.write_text(json.dumps({"type": "FeatureCollection", "features": [inside, far, straddle] * 400}))
    got = {d["dauid"]: d for d in census.assign_das(path, areas)}
    assert got["59150001"] == {"dauid": "59150001", "dguid": "2021S051259150001", "area": "Kitsilano", "share": 1.0}
    assert "59150002" not in got
    square = shape(straddle["geometry"])
    shares = {name: square.intersection(polygon).area / square.area for name, polygon in areas.items()}
    best = max(shares, key=shares.get)
    assert 0.5 <= shares[best] < 1, "the test square should straddle a boundary"
    assert got["59150003"]["area"] == best and got["59150003"]["share"] == round(shares[best], 4)
    path.write_text(json.dumps({"type": "FeatureCollection", "features": [inside]}))
    with pytest.raises(validate.SchemaDriftError, match="only 1 returned"):
        census.assign_das(path, areas)


def test_recorded_census_adds_up():
    result = json.loads((FIXTURES / "census.json").read_text())
    assert [r["area"] for r in result["areas"]] == list(LOCAL_AREAS)
    assert sum(r["population"] for r in result["areas"]) == result["check"]["population_built"]
    assert abs(result["check"]["difference_share"]) < 0.01
    for r in result["areas"]:
        assert 0 < r["renter_share"] < 1 and 0 <= r["highrise_share"] <= r["apartment_share"] <= 1


def test_model_panel_is_complete_and_models_report_intervals(fixture_run):
    m = fixture_run["findings"]["models"]
    assert m["observations"] == m["areas"] * m["years"] == 22 * (m["window"][1] - m["window"][0] + 1)
    for term in m["full"]:
        assert term["low"] <= term["irr"] <= term["high"]
    assert len(m["observed_over_expected"]) == 22
    assert [r["area"] for r in m["observed_over_expected"]] == sorted(LOCAL_AREAS)
