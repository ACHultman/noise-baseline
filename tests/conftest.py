from __future__ import annotations

import json
import shutil
from dataclasses import replace
from pathlib import Path

import pytest

from noise_baseline import census, pipeline, sources
from noise_baseline.fetch import Fetcher

FIXTURES = Path(__file__).parent / "fixtures"
ROOT = Path(__file__).parent.parent


class FakePortal:
    """Answers the pipeline's requests from the recorded files. Tests can swap a response."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, dict[str, str]]] = []
        self.overrides: dict[str, tuple[int, bytes]] = {}

    def __call__(self, url: str, headers: dict[str, str]) -> tuple[int, bytes]:
        self.calls.append((url, headers))
        for key, dataset in sources.DATASETS.items():
            if url.startswith(dataset.export_url):
                name = f"{key}.{dataset.export_format}"
            elif url == dataset.meta_url:
                name = f"{key}.dataset.json"
            else:
                continue
            if name in self.overrides:
                return self.overrides[name]
            return 200, (FIXTURES / "portal" / name).read_bytes()
        return 404, b"not recorded"


@pytest.fixture
def portal() -> FakePortal:
    return FakePortal()


@pytest.fixture
def small_datasets(monkeypatch):
    """The recorded samples are small, so lower the row floors. Nothing else about the specs changes."""
    floors = {"requests_current": 10_000, "requests_archive": 10_000, "permits": 100, "licences": 100, "areas": 22}
    monkeypatch.setattr(sources, "DATASETS", {k: replace(d, min_rows=floors[k]) for k, d in sources.DATASETS.items()})
    monkeypatch.setattr(pipeline, "DATASETS", sources.DATASETS)
    monkeypatch.setattr(census, "build_census", lambda fetcher, areas_path: json.loads((FIXTURES / "census.json").read_text()))


@pytest.fixture
def fetcher(tmp_path, portal) -> Fetcher:
    return Fetcher(tmp_path / "raw", transport=portal, delay_s=0, sleep=lambda s: None)


@pytest.fixture(scope="session")
def fixture_run(tmp_path_factory):
    """One full pipeline run over the recorded fixtures, shared by the tests that only read its output."""
    root = tmp_path_factory.mktemp("run")
    mp = pytest.MonkeyPatch()
    floors = {"requests_current": 10_000, "requests_archive": 10_000, "permits": 100, "licences": 100, "areas": 22}
    patched = {k: replace(d, min_rows=floors[k]) for k, d in sources.DATASETS.items()}
    mp.setattr(sources, "DATASETS", patched)
    mp.setattr(pipeline, "DATASETS", patched)
    mp.setattr(census, "build_census", lambda fetcher, areas_path: json.loads((FIXTURES / "census.json").read_text()))
    shutil.copy(ROOT / "README.md", root / "README.md")
    portal = FakePortal()
    try:
        result = pipeline.run(root, Fetcher(root / "data" / "raw", transport=portal, delay_s=0, sleep=lambda s: None))
    finally:
        mp.undo()
    return {"root": root, "portal": portal, **result}
