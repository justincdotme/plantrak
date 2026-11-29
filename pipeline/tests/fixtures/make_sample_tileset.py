#!/usr/bin/env python3
"""Build the tiny committed tileset the browser scoring tests run against.

Synthetic hexes only, so CI never needs the FCC downloads.
"""

import json
import subprocess
import sys
from pathlib import Path

import h3
import h3.api.basic_int as h3i

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import numpy as np

from coverage_pipeline.dissolve import dissolve_group
from coverage_pipeline.tiles import (
    LAYER_NAME,
    MAX_ZOOM,
    MIN_ZOOM,
    tippecanoe_command,
)

OUT_DIR = Path(__file__).resolve().parents[3] / "web" / "public" / "data"
FIXTURE_DIR = Path(__file__).resolve().parents[3] / "web" / "test" / "fixtures"

WEST, EAST, LAT = -119.00, -118.90, 39.00
# Deliberately much larger than the coverage corridor so the fixture contains points that
# are inside the data footprint but in a tile the archive omits entirely.
FOOTPRINT = [-119.30, 38.80, -118.60, 39.20]


def corridor_cells(steps: int = 40, ring: int = 2) -> list[int]:
    cells: set[int] = set()
    for i in range(steps + 1):
        lng = WEST + (EAST - WEST) * i / steps
        for c in h3.grid_disk(h3.latlng_to_cell(LAT, lng, 9), ring):
            cells.add(h3.str_to_int(c))
    return sorted(cells)


def build() -> None:
    cells = corridor_cells()
    midpoint = (WEST + EAST) / 2

    def lng_of(cell: int) -> float:
        return h3i.cell_to_latlng(cell)[1]

    west_half = [c for c in cells if lng_of(c) < midpoint]
    east_half = [c for c in cells if lng_of(c) >= midpoint]

    # A punched-out cell inside the footprint proves tier 0 differs from unknown.
    hole = h3.str_to_int(h3.latlng_to_cell(LAT, midpoint - 0.002, 9))
    west_half = [c for c in west_half if c != hole]
    east_half = [c for c in east_half if c != hole]

    groups = [
        ("alpha", "outdoor", 4, west_half),
        ("alpha", "outdoor", 3, east_half),
        ("alpha", "vehicle", 4, west_half),
        ("beta", "outdoor", 1, cells),
        ("beta", "vehicle", 1, [c for c in cells if c != hole]),
    ]

    geojsonl = OUT_DIR / "sample-coverage.geojsonl"
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with geojsonl.open("w", encoding="utf-8") as fh:
        for provider, env, tier, group in groups:
            for feature in dissolve_group(np.array(group, dtype=np.uint64), provider, env, tier):
                fh.write(json.dumps(feature, separators=(",", ":")) + "\n")

    archive = OUT_DIR / "sample-coverage.pmtiles"
    subprocess.run(tippecanoe_command(geojsonl, archive), check=True)
    subprocess.run(["pmtiles", "verify", str(archive)], check=True)
    geojsonl.unlink()

    (OUT_DIR / "sample-coverage.meta.json").write_text(
        json.dumps(
            {
                "asOf": "2025-12-31",
                "asOfLabel": "December 31, 2025",
                "vintageCode": "D25",
                "published": "2026-08-04",
                "providers": [
                    {
                        "slug": "alpha",
                        "displayName": "Alpha",
                        "providerId": 1,
                        "hue": 200,
                        "tiersPresent": [3, 4],
                    },
                    {
                        "slug": "beta",
                        "displayName": "Beta",
                        "providerId": 2,
                        "hue": 20,
                        "tiersPresent": [1],
                    },
                ],
                "mvnos": [],
                "states": ["32"],
                "tiers": {
                    "5": "5G-NR ≥35/3 Mbps",
                    "4": "5G-NR ≥7/1 Mbps",
                    "3": "4G LTE ≥5/1 Mbps",
                    "2": "3G data",
                    "1": "Voice/text only",
                    "0": "No coverage",
                },
                "tiersUnavailable": [2, 5],
                "environments": ["vehicle", "outdoor"],
                "analysisZoom": MAX_ZOOM,
                "minZoom": MIN_ZOOM,
                "maxZoom": MAX_ZOOM,
                "layerName": LAYER_NAME,
                "archiveBytes": archive.stat().st_size,
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )

    w, s, e, n = FOOTPRINT
    (OUT_DIR / "sample-footprint.geojson").write_text(
        json.dumps(
            {
                "type": "Feature",
                "properties": {"states": ["32"], "source": "synthetic"},
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [[[w, s], [e, s], [e, n], [w, n], [w, s]]],
                },
            },
            separators=(",", ":"),
        )
        + "\n",
        encoding="utf-8",
    )

    tier4_lat, tier4_lng = h3i.cell_to_latlng(west_half[len(west_half) // 2])
    tier3_lat, tier3_lng = h3i.cell_to_latlng(east_half[len(east_half) // 2])
    hole_lat, hole_lng = h3i.cell_to_latlng(hole)
    FIXTURE_DIR.mkdir(parents=True, exist_ok=True)
    (FIXTURE_DIR / "sample-points.json").write_text(
        json.dumps(
            {
                "line": {"type": "LineString", "coordinates": [[WEST, LAT], [EAST, LAT]]},
                "footprint": FOOTPRINT,
                "points": [
                    {
                        "name": "tier4",
                        "lon": tier4_lng,
                        "lat": tier4_lat,
                        "expect": {
                            "alpha": {"vehicle": 4, "outdoor": 4},
                            "beta": {"vehicle": 1, "outdoor": 1},
                        },
                    },
                    {
                        "name": "tier3",
                        "lon": tier3_lng,
                        "lat": tier3_lat,
                        "expect": {
                            "alpha": {"vehicle": 0, "outdoor": 3},
                            "beta": {"vehicle": 1, "outdoor": 1},
                        },
                    },
                    {
                        "name": "hole",
                        "lon": hole_lng,
                        "lat": hole_lat,
                        "expect": {
                            "alpha": {"vehicle": 0, "outdoor": 0},
                            "beta": {"vehicle": 0, "outdoor": 1},
                        },
                    },
                    {
                        "name": "empty",
                        "lon": -119.25,
                        "lat": 38.85,
                        "expect": {
                            "alpha": {"vehicle": 0, "outdoor": 0},
                            "beta": {"vehicle": 0, "outdoor": 0},
                        },
                    },
                    {
                        "name": "outside",
                        "lon": -118.5,
                        "lat": 39.0,
                        "expect": {
                            "alpha": {"vehicle": None, "outdoor": None},
                            "beta": {"vehicle": None, "outdoor": None},
                        },
                    },
                ],
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )

    print(f"sample archive {archive} ({archive.stat().st_size / 1e3:,.0f} kB)")
    print(f"cells: {len(cells)}, west {len(west_half)}, east {len(east_half)}, hole {hex(hole)}")


if __name__ == "__main__":
    build()
