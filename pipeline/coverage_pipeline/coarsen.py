"""Aggregate res-9 cells to coarser parents with a max rule, then dissolve to GeoJSON."""

import json
import time
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq

from coverage_pipeline import paths
from coverage_pipeline.config import load_config
from coverage_pipeline.dissolve import cells_to_parents, dissolve_group
from coverage_pipeline.tiers import ENVIRONMENTS


def aggregate_to_coarse(
    cells: np.ndarray, tiers: np.ndarray, coarse_res: int
) -> tuple[np.ndarray, np.ndarray]:
    """Return (parent_cells, assigned_tiers) using a max rule.

    Each parent takes the highest tier found among its res-9 children. Parents
    with no covered children are omitted. This keeps thin corridors (highways)
    visible at overview zooms; overstatement is bounded by the coarse cell size
    and resolves at zoom 9 where res-9 source geometry takes over.
    """
    parents = cells_to_parents(cells, coarse_res)
    unique_parents, inverse = np.unique(parents, return_inverse=True)
    n_parents = len(unique_parents)

    assigned = np.zeros(n_parents, dtype=np.uint8)
    np.maximum.at(assigned, inverse, tiers)

    mask = assigned > 0
    return unique_parents[mask], assigned[mask]


def _coarsen_one(reduced_root: Path, out_path: Path, coarse_res: int, label: str) -> int:
    """Write coarsened GeoJSON for a single resolution, return feature count."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    features = 0
    with out_path.open("w", encoding="utf-8") as fh:
        for provider in load_config().providers:
            for env in ENVIRONMENTS:
                part = reduced_root / f"provider={provider.slug}" / f"env={env}" / "part-0.parquet"
                if not part.exists():
                    raise FileNotFoundError(f"{part} missing; run the reduce stage first")
                table = pq.read_table(part)
                cells = table["cell"].to_numpy(zero_copy_only=False).astype(np.uint64)
                raw_tiers = table["tier"].to_numpy(zero_copy_only=False).astype(np.uint8)

                coarse_cells, coarse_tiers = aggregate_to_coarse(cells, raw_tiers, coarse_res)

                for tier in sorted(np.unique(coarse_tiers).tolist()):
                    subset = coarse_cells[coarse_tiers == tier]
                    written = 0
                    for feature in dissolve_group(subset, provider.slug, env, tier):
                        fh.write(json.dumps(feature, separators=(",", ":")))
                        fh.write("\n")
                        written += 1
                    features += written
                    print(
                        f"  {provider.slug:<6} {env:<8} tier {tier}  "
                        f"{subset.size:>8,} res-{coarse_res} cells -> {written:>4} features",
                        flush=True,
                    )
    size_mb = out_path.stat().st_size / 1e6
    print(f"{label}: {features:,} features ({size_mb:,.0f} MB)")
    return features


def coarsen_all(reduced_root: Path | None = None) -> None:
    reduced_root = reduced_root or paths.REDUCED
    started = time.monotonic()

    total = 0
    total += _coarsen_one(reduced_root, paths.GEOJSONL_COARSE, 6, "res-6 coarse")
    total += _coarsen_one(reduced_root, paths.GEOJSONL_MIDDLE, 7, "res-7 middle")

    print(f"coarsen total: {total:,} features in {time.monotonic() - started:.0f}s")
