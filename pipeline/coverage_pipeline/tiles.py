"""Bake dissolved features into a single PMTiles archive via a three-source zoom pyramid.

Coarse zooms (4-6) use res-6 geometry, middle zooms (7-8) use res-7, and detail
zooms (9-12) use the full res-9 dissolve. tile-join merges all three into one
archive with a single layer name so the frontend needs no change.
"""

import json
import subprocess
import tempfile
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq

from coverage_pipeline import paths
from coverage_pipeline.config import load_config
from coverage_pipeline.manifest import Manifest
from coverage_pipeline.tiers import ENVIRONMENTS, TIER_LABELS

LAYER_NAME = "coverage"
MIN_ZOOM = 4
MAX_ZOOM = 12
COARSE_MAX_ZOOM = 6
MIDDLE_MIN_ZOOM = 7
MIDDLE_MAX_ZOOM = 8
DETAIL_MIN_ZOOM = 9
# Scoring reads polygons at maxzoom, where -pS leaves geometry unsimplified, so a
# point-in-polygon test is exact to the MVT integer grid (about 2.4 m at z12).
ANALYSIS_ZOOM = MAX_ZOOM

AS_OF = "2025-12-31"
PUBLISHED = "2026-08-04"

_ATTR_FLAGS = [
    "-T",
    "tier:int",
    "-T",
    "env:string",
    "-T",
    "provider:string",
    "-y",
    "provider",
    "-y",
    "env",
    "-y",
    "tier",
]


def tippecanoe_coarse_command(source: Path, out: Path) -> list[str]:
    return [
        "tippecanoe",
        "-o",
        str(out),
        "-f",
        "-P",
        "-l",
        LAYER_NAME,
        "-Z",
        str(MIN_ZOOM),
        "-z",
        str(COARSE_MAX_ZOOM),
        "-pS",
        "-pt",
        "-as",
        *_ATTR_FLAGS,
        str(source),
    ]


def tippecanoe_middle_command(source: Path, out: Path) -> list[str]:
    return [
        "tippecanoe",
        "-o",
        str(out),
        "-f",
        "-P",
        "-l",
        LAYER_NAME,
        "-Z",
        str(MIDDLE_MIN_ZOOM),
        "-z",
        str(MIDDLE_MAX_ZOOM),
        "-pS",
        "-pt",
        "-as",
        *_ATTR_FLAGS,
        str(source),
    ]


def tippecanoe_detail_command(source: Path, out: Path) -> list[str]:
    return [
        "tippecanoe",
        "-o",
        str(out),
        "-f",
        "-P",
        "-l",
        LAYER_NAME,
        "-Z",
        str(DETAIL_MIN_ZOOM),
        "-z",
        str(MAX_ZOOM),
        "-pS",
        "-pt",
        "-as",
        *_ATTR_FLAGS,
        str(source),
    ]


def tile_join_command(coarse: Path, middle: Path, detail: Path, out: Path) -> list[str]:
    return [
        "tile-join",
        "-o",
        str(out),
        "-f",
        str(coarse),
        str(middle),
        str(detail),
    ]


def tiers_present(reduced_root: Path, slug: str) -> list[int]:
    seen: set[int] = set()
    for env in ENVIRONMENTS:
        part = reduced_root / f"provider={slug}" / f"env={env}" / "part-0.parquet"
        if part.exists():
            table = pq.read_table(part, columns=["tier"])
            seen.update(int(t) for t in np.unique(table["tier"].to_numpy(zero_copy_only=False)))
    return sorted(seen)


def write_meta(manifest: Manifest, out: Path, archive: Path) -> Path:
    config = load_config()
    providers = [
        {
            "slug": p.slug,
            "displayName": p.display_name,
            "providerId": p.provider_id,
            "hue": p.hue,
            "tiersPresent": tiers_present(paths.REDUCED, p.slug),
        }
        for p in config.providers
        if p.data_dir in manifest.carriers
    ]
    all_tiers = {t for p in providers for t in p["tiersPresent"]}
    meta = {
        "asOf": AS_OF,
        "asOfLabel": config.as_of_label,
        "vintageCode": manifest.vintage_code,
        "published": PUBLISHED,
        "generated": datetime.now(UTC).isoformat(timespec="seconds"),
        "providers": providers,
        "mvnos": [
            {"slug": m.slug, "displayName": m.display_name, "host": m.host} for m in config.mvnos
        ],
        "states": list(manifest.states),
        "tiers": {str(k): v for k, v in TIER_LABELS.items()},
        "tiersUnavailable": sorted(set(TIER_LABELS) - all_tiers - {0}),
        "environments": list(ENVIRONMENTS),
        "analysisZoom": ANALYSIS_ZOOM,
        "minZoom": MIN_ZOOM,
        "maxZoom": MAX_ZOOM,
        "layerName": LAYER_NAME,
        "archiveBytes": archive.stat().st_size if archive.exists() else 0,
    }
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    return out


def build_tiles(manifest: Manifest, source: Path | None = None, out: Path | None = None) -> Path:
    source = source or paths.GEOJSONL
    coarse_source = paths.GEOJSONL_COARSE
    middle_source = paths.GEOJSONL_MIDDLE
    out = out or paths.PMTILES
    if not source.exists():
        raise FileNotFoundError(f"{source} missing; run the dissolve stage first")
    if not coarse_source.exists():
        raise FileNotFoundError(f"{coarse_source} missing; run the coarsen stage first")
    if not middle_source.exists():
        raise FileNotFoundError(f"{middle_source} missing; run the coarsen stage first")
    out.parent.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory() as tmp:
        coarse_tiles = Path(tmp) / "coarse.pmtiles"
        middle_tiles = Path(tmp) / "middle.pmtiles"
        detail_tiles = Path(tmp) / "detail.pmtiles"

        cmd_coarse = tippecanoe_coarse_command(coarse_source, coarse_tiles)
        print("  " + " ".join(cmd_coarse), flush=True)
        subprocess.run(cmd_coarse, check=True)

        cmd_middle = tippecanoe_middle_command(middle_source, middle_tiles)
        print("  " + " ".join(cmd_middle), flush=True)
        subprocess.run(cmd_middle, check=True)

        cmd_detail = tippecanoe_detail_command(source, detail_tiles)
        print("  " + " ".join(cmd_detail), flush=True)
        subprocess.run(cmd_detail, check=True)

        cmd_join = tile_join_command(coarse_tiles, middle_tiles, detail_tiles, out)
        print("  " + " ".join(cmd_join), flush=True)
        subprocess.run(cmd_join, check=True)

    subprocess.run(["pmtiles", "verify", str(out)], check=True)

    meta = write_meta(manifest, paths.COVERAGE_META, out)
    print(f"wrote {out} ({out.stat().st_size / 1e6:,.0f} MB) and {meta}")
    return out
