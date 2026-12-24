"""The 22 local areas as shapes for the page: SVG paths, label points and who borders whom."""

from __future__ import annotations

import json
import math
from pathlib import Path

from shapely.geometry import shape
from shapely.validation import make_valid

from .sources import LOCAL_AREAS
from .validate import SchemaDriftError

WIDTH = 1000
SIMPLIFY_DEGREES = 0.00012  # about 10 m


def build_areas(path: Path) -> dict:
    features = json.loads(path.read_text())["features"]
    shapes = {f["properties"]["name"]: make_valid(shape(f["geometry"])) for f in features}
    if sorted(shapes) != sorted(LOCAL_AREAS):
        raise SchemaDriftError(f"local-area-boundary: expected the 22 known names, got {sorted(shapes)}")
    west = min(s.bounds[0] for s in shapes.values())
    south = min(s.bounds[1] for s in shapes.values())
    east = max(s.bounds[2] for s in shapes.values())
    north = max(s.bounds[3] for s in shapes.values())
    # Equirectangular, with longitude shrunk by the cosine of the city's latitude. Fine at this size.
    k = math.cos(math.radians((south + north) / 2))
    scale = WIDTH / ((east - west) * k)
    height = round((north - south) * scale)

    def project(lon: float, lat: float) -> tuple[float, float]:
        return round((lon - west) * k * scale, 1), round((north - lat) * scale, 1)

    def ring_path(coords) -> str:
        points = [project(x, y) for x, y in coords]
        return "M" + "L".join(f"{x:g},{y:g}" for x, y in points) + "Z"

    areas = []
    for name in LOCAL_AREAS:
        simple = shapes[name].simplify(SIMPLIFY_DEGREES, preserve_topology=True)
        polygons = [simple] if simple.geom_type == "Polygon" else list(simple.geoms)
        path_d = "".join(ring_path(p.exterior.coords) for p in polygons if p.geom_type == "Polygon")
        label = shapes[name].representative_point()
        lx, ly = project(label.x, label.y)
        areas.append({"name": name, "path": path_d, "label": [lx, ly]})
    # Two areas are neighbours if their boundaries share more than a corner.
    neighbours = {
        a: sorted(
            b
            for b in LOCAL_AREAS
            if b != a and shapes[a].buffer(0.0002).intersection(shapes[b].buffer(0.0002)).area > 2e-7
        )
        for a in LOCAL_AREAS
    }
    return {"width": WIDTH, "height": height, "areas": areas, "neighbours": neighbours}
