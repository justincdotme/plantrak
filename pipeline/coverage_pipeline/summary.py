"""Human-readable rollup of what the pipeline produced."""

import h3.api.basic_int as h3i
import numpy as np
import pyarrow.parquet as pq

from coverage_pipeline import paths
from coverage_pipeline.config import load_config
from coverage_pipeline.manifest import Manifest, print_manifest, report_gaps
from coverage_pipeline.tiers import ENVIRONMENTS, TIER_LABELS

# Res-9 cells vary by a few percent with latitude; one representative cell is close enough
# for a coverage-area rollup and avoids an area call per cell.
REFERENCE_CELL = h3i.latlng_to_cell(40.0, -118.0, 9)


def _cell_area_km2() -> float:
    return h3i.cell_area(REFERENCE_CELL, unit="km^2")


def print_summary(manifest: Manifest) -> None:
    print_manifest(manifest)
    for line in report_gaps(manifest):
        print(f"  MISSING: {line}")

    area = _cell_area_km2()
    print(f"\napproximate area per res-9 cell: {area:.4f} km2\n")
    header = f"{'provider':<10}{'env':<10}" + "".join(
        f"{'tier ' + str(t):>16}" for t in (5, 4, 3, 2, 1)
    )
    print(header)
    print("-" * len(header))

    for provider in load_config().providers:
        if provider.data_dir not in manifest.carriers:
            continue
        for env in ENVIRONMENTS:
            part = paths.REDUCED / f"provider={provider.slug}" / f"env={env}" / "part-0.parquet"
            if not part.exists():
                continue
            tiers = pq.read_table(part, columns=["tier"])["tier"].to_numpy(zero_copy_only=False)
            values, counts = np.unique(tiers, return_counts=True)
            hist = dict(zip((int(v) for v in values), (int(c) for c in counts), strict=True))
            cells = "".join(f"{hist.get(t, 0) * area:>15,.0f}" + " " for t in (5, 4, 3, 2, 1))
            print(f"{provider.slug:<10}{env:<10}{cells}")

    print("\nkm2 covered, by best tier for that environment")
    for tier in (5, 4, 3, 2, 1):
        print(f"  tier {tier}: {TIER_LABELS[tier]}")

    print()
    for label, path in (
        ("reduced parquet", paths.REDUCED),
        ("dissolved geojsonl", paths.GEOJSONL),
        ("pmtiles archive", paths.PMTILES),
        ("footprint", paths.FOOTPRINT),
    ):
        if not path.exists():
            print(f"  {label:<20} (not built)")
        elif path.is_dir():
            total = sum(p.stat().st_size for p in path.rglob("*") if p.is_file())
            print(f"  {label:<20} {total / 1e6:>10,.0f} MB")
        else:
            print(f"  {label:<20} {path.stat().st_size / 1e6:>10,.0f} MB")
