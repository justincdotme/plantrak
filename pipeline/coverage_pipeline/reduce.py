"""Collapse every technology file into one best tier per cell, per provider, per environment."""

from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

from coverage_pipeline import paths
from coverage_pipeline.config import load_config
from coverage_pipeline.gpkg import read_cells, validate_source
from coverage_pipeline.manifest import Manifest, SourceFile
from coverage_pipeline.tiers import ENV_CODE_IN_VEHICLE, ENV_OUTDOOR, ENV_VEHICLE

SCHEMA = pa.schema(
    [
        pa.field("cell", pa.uint64(), nullable=False),
        pa.field("tier", pa.uint8(), nullable=False),
    ]
)

ROW_GROUP_SIZE = 1_000_000


def best_tier_per_cell(cells: np.ndarray, tiers: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Keep the highest tier seen for each cell, returned sorted ascending by cell."""
    if cells.size == 0:
        return cells.astype(np.uint64), tiers.astype(np.uint8)
    # Primary key is the cell, secondary is descending tier, so the first row of each cell
    # run already carries the winner.
    order = np.lexsort((-tiers.astype(np.int16), cells))
    cells = cells[order]
    tiers = tiers[order]
    first = np.empty(cells.size, dtype=bool)
    first[0] = True
    np.not_equal(cells[1:], cells[:-1], out=first[1:])
    return cells[first], tiers[first].astype(np.uint8)


def _gather(files: list[tuple[Path, SourceFile]], env: str) -> tuple[np.ndarray, np.ndarray]:
    cell_chunks: list[np.ndarray] = []
    tier_chunks: list[np.ndarray] = []
    for gpkg, source in files:
        cells, envs = read_cells(gpkg)
        if env == ENV_VEHICLE:
            cells = cells[envs == ENV_CODE_IN_VEHICLE]
        cell_chunks.append(cells)
        tier_chunks.append(np.full(cells.size, source.tier, dtype=np.uint8))
        print(
            f"    {source.tech_token:<11} {source.state_fips}  {cells.size:>10,} cells",
            flush=True,
        )
    if not cell_chunks:
        return np.empty(0, dtype=np.uint64), np.empty(0, dtype=np.uint8)
    return np.concatenate(cell_chunks), np.concatenate(tier_chunks)


def _write(cells: np.ndarray, tiers: np.ndarray, out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    table = pa.table({"cell": pa.array(cells), "tier": pa.array(tiers)}, schema=SCHEMA)
    with pq.ParquetWriter(
        out_dir / "part-0.parquet",
        SCHEMA,
        compression="zstd",
        compression_level=3,
        use_dictionary=False,
        write_statistics=True,
        write_page_index=True,
        version="2.6",
        data_page_version="2.0",
        sorting_columns=[pq.SortingColumn(0)],
    ) as writer:
        writer.write_table(table, row_group_size=ROW_GROUP_SIZE)


def reduce_provider(
    files: list[tuple[Path, SourceFile]], out_root: Path, slug: str
) -> dict[str, dict[int, int]]:
    """Write both environments for one provider and return tier histograms per environment."""
    counts: dict[str, dict[int, int]] = {}
    sets: dict[str, tuple[np.ndarray, np.ndarray]] = {}

    for env in (ENV_OUTDOOR, ENV_VEHICLE):
        print(f"  {slug} / {env}", flush=True)
        cells, tiers = _gather(files, env)
        cells, tiers = best_tier_per_cell(cells, tiers)
        sets[env] = (cells, tiers)
        values, freq = np.unique(tiers, return_counts=True)
        counts[env] = {int(v): int(c) for v, c in zip(values, freq, strict=True)}
        _write(cells, tiers, out_root / f"provider={slug}" / f"env={env}")

    _assert_vehicle_is_subset(sets, slug)
    return counts


def _assert_vehicle_is_subset(sets: dict[str, tuple[np.ndarray, np.ndarray]], slug: str) -> None:
    """In-vehicle coverage is physically a subset of outdoor, so every vehicle cell must
    appear in the outdoor set. A violation means environmnt no longer encodes 1 as in-vehicle.
    """
    out_cells, out_tiers = sets[ENV_OUTDOOR]
    veh_cells, veh_tiers = sets[ENV_VEHICLE]
    if veh_cells.size == 0:
        return
    idx = np.searchsorted(out_cells, veh_cells)
    idx = np.clip(idx, 0, max(out_cells.size - 1, 0))
    found = out_cells[idx] == veh_cells
    if not found.all():
        raise ValueError(
            f"{slug}: {int((~found).sum())} in-vehicle cells are absent from the outdoor set. "
            "The environmnt encoding differs from what CLAUDE.md records; stop and re-verify."
        )
    if (veh_tiers > out_tiers[idx]).any():
        raise ValueError(
            f"{slug}: some in-vehicle cells score above their outdoor tier. "
            "The environmnt encoding differs from what CLAUDE.md records; stop and re-verify."
        )


def reduce_all(
    manifest: Manifest, out_root: Path | None = None
) -> dict[str, dict[str, dict[int, int]]]:
    out_root = out_root or paths.REDUCED
    config = load_config()
    summary: dict[str, dict[str, dict[int, int]]] = {}

    for carrier, sources in manifest.by_carrier().items():
        provider = config.by_data_dir(carrier)
        files: list[tuple[Path, SourceFile]] = []
        for source in sorted(sources, key=lambda s: (s.state_fips, s.tech_token)):
            gpkg = paths.EXTRACTED / source.carrier_dir / source.state_dir / source.extracted_name
            if not gpkg.exists():
                raise FileNotFoundError(f"{gpkg} not extracted; run the ingest stage first")
            validate_source(gpkg, source)
            files.append((gpkg, source))
        summary[provider.slug] = reduce_provider(files, out_root, provider.slug)

    for slug, envs in summary.items():
        for env, hist in envs.items():
            total = sum(hist.values())
            breakdown = "  ".join(f"tier {t}: {c:,}" for t, c in sorted(hist.items(), reverse=True))
            print(f"{slug:<6} {env:<8} {total:>12,} cells   {breakdown}")
    return summary
