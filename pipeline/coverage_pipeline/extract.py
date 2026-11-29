"""Idempotent unzip of the FCC tree into a mirrored working directory."""

import zipfile
from pathlib import Path

from coverage_pipeline import paths
from coverage_pipeline.manifest import Manifest, SourceFile


def _target_for(source: SourceFile, dest_root: Path) -> Path:
    return dest_root / source.carrier_dir / source.state_dir / source.extracted_name


def _is_current(target: Path, zip_path: Path) -> bool:
    return target.exists() and target.stat().st_mtime >= zip_path.stat().st_mtime


def extract_one(source: SourceFile, dest_root: Path | None = None) -> Path:
    dest_root = dest_root or paths.EXTRACTED
    target = _target_for(source, dest_root)
    if _is_current(target, source.zip_path):
        return target

    target.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(source.zip_path) as z:
        members = [n for n in z.namelist() if n.lower().endswith(".gpkg")]
        if len(members) != 1:
            raise ValueError(f"expected exactly one GeoPackage in {source.zip_path}, got {members}")
        # Extract to a sibling temp name so an interrupted run never leaves a truncated
        # GeoPackage that the mtime check would then treat as current.
        staging = target.with_suffix(".gpkg.partial")
        with z.open(members[0]) as src, staging.open("wb") as dst:
            while chunk := src.read(8 << 20):
                dst.write(chunk)
        staging.replace(target)
    return target


def extract_all(manifest: Manifest, dest_root: Path | None = None) -> dict[Path, Path]:
    dest_root = dest_root or paths.EXTRACTED
    extracted: dict[Path, Path] = {}
    skipped = 0
    written_bytes = 0

    for source in manifest.files:
        target = _target_for(source, dest_root)
        if _is_current(target, source.zip_path):
            skipped += 1
            extracted[source.zip_path] = target
            continue
        print(f"  extracting {source.zip_path.name}", flush=True)
        target = extract_one(source, dest_root)
        written_bytes += target.stat().st_size
        extracted[source.zip_path] = target

    total = sum(t.stat().st_size for t in extracted.values())
    print(
        f"extracted {len(extracted) - skipped} archive(s) "
        f"({written_bytes / 1e9:.1f} GB written), skipped {skipped} already current; "
        f"tree is {total / 1e9:.1f} GB"
    )
    return extracted
