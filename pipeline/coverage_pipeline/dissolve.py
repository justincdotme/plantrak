"""Turn cell sets into dissolved polygons, one newline-delimited GeoJSON Feature per partition."""

import json
import time
from pathlib import Path

import h3.api.basic_int as h3i
import numpy as np
import pyarrow.parquet as pq

from coverage_pipeline import paths
from coverage_pipeline.config import load_config
from coverage_pipeline.tiers import ENVIRONMENTS

# Partitioning bounds the memory of a single dissolve and keeps features small enough for
# tippecanoe to place well. Res 3 gives roughly 120 partitions over the western states.
PARTITION_RES = 3

_RES_MASK = np.uint64(0xF) << np.uint64(52)


def cells_to_parents(cells: np.ndarray, res: int) -> np.ndarray:
    """Vectorized H3 cell_to_parent.

    Replicates the C library's bit layout so results are identical to h3.cell_to_parent;
    the tests verify equivalence. A per-cell Python call would cost minutes over tens of
    millions of rows.
    """
    digit_mask = np.uint64((1 << (3 * (15 - res))) - 1)
    return (cells & ~_RES_MASK) | (np.uint64(res) << np.uint64(52)) | digit_mask


def partition(cells: np.ndarray, res: int = PARTITION_RES) -> list[np.ndarray]:
    if cells.size == 0:
        return []
    parents = cells_to_parents(cells, res)
    order = np.argsort(parents, kind="stable")
    cells, parents = cells[order], parents[order]
    bounds = np.flatnonzero(parents[1:] != parents[:-1]) + 1
    return np.split(cells, bounds)


def dissolve_group(cells: np.ndarray, provider: str, env: str, tier: int):
    """One Feature per partition. Duplicates are removed because h3 leaves them undefined."""
    for chunk in partition(np.unique(cells)):
        yield {
            "type": "Feature",
            "geometry": h3i.cells_to_geo(chunk.tolist(), tight=False),
            "properties": {"provider": provider, "env": env, "tier": int(tier)},
        }


def dissolve_all(reduced_root: Path | None = None, out_path: Path | None = None) -> Path:
    reduced_root = reduced_root or paths.REDUCED
    out_path = out_path or paths.GEOJSONL
    out_path.parent.mkdir(parents=True, exist_ok=True)

    started = time.monotonic()
    features = 0
    with out_path.open("w", encoding="utf-8") as fh:
        for provider in load_config().providers:
            for env in ENVIRONMENTS:
                part = reduced_root / f"provider={provider.slug}" / f"env={env}" / "part-0.parquet"
                if not part.exists():
                    raise FileNotFoundError(f"{part} missing; run the reduce stage first")
                table = pq.read_table(part)
                cells = table["cell"].to_numpy(zero_copy_only=False).astype(np.uint64)
                tiers = table["tier"].to_numpy(zero_copy_only=False).astype(np.uint8)
                for tier in sorted(np.unique(tiers).tolist()):
                    subset = cells[tiers == tier]
                    written = 0
                    for feature in dissolve_group(subset, provider.slug, env, tier):
                        fh.write(json.dumps(feature, separators=(",", ":")))
                        fh.write("\n")
                        written += 1
                    features += written
                    print(
                        f"  {provider.slug:<6} {env:<8} tier {tier}  "
                        f"{subset.size:>10,} cells -> {written:>4} features",
                        flush=True,
                    )

    size_mb = out_path.stat().st_size / 1e6
    print(
        f"wrote {features:,} features to {out_path} ({size_mb:,.0f} MB) "
        f"in {time.monotonic() - started:.0f}s"
    )
    return out_path
