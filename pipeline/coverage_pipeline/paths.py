"""Canonical locations, resolved against the repo root so stages agree without passing paths."""

from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]

DATA_ROOT = REPO_ROOT / "carrier-trak-data"
EXTRACTED = REPO_ROOT / "data" / "extracted"
INTERMEDIATE = REPO_ROOT / "data" / "intermediate"
REDUCED = INTERMEDIATE / "reduced"
GEOJSONL = INTERMEDIATE / "coverage.geojsonl"
GEOJSONL_COARSE = INTERMEDIATE / "coverage-coarse.geojsonl"
GEOJSONL_MIDDLE = INTERMEDIATE / "coverage-middle.geojsonl"

PUBLIC_DATA = REPO_ROOT / "web" / "public" / "data"
PMTILES = PUBLIC_DATA / "coverage.pmtiles"
COVERAGE_META = PUBLIC_DATA / "coverage.meta.json"
FOOTPRINT = PUBLIC_DATA / "footprint.geojson"

PROVIDERS_CONFIG = REPO_ROOT / "config" / "providers.json"
