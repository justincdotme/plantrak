"""Stage runner. Stages are importable individually so a failed run can resume mid-pipeline."""

import argparse
import sys

STAGES = ("ingest", "reduce", "dissolve", "coarsen", "tiles", "footprint", "summary")


def _run_ingest() -> None:
    from coverage_pipeline import extract, manifest

    mf = manifest.build_manifest()
    manifest.print_manifest(mf)
    gaps = manifest.report_gaps(mf)
    for line in gaps:
        print(f"  MISSING: {line}")
    extract.extract_all(mf)


def _run_reduce() -> None:
    from coverage_pipeline import manifest, reduce

    reduce.reduce_all(manifest.build_manifest())


def _run_dissolve() -> None:
    from coverage_pipeline import dissolve

    dissolve.dissolve_all()


def _run_coarsen() -> None:
    from coverage_pipeline import coarsen

    coarsen.coarsen_all()


def _run_tiles() -> None:
    from coverage_pipeline import manifest, tiles

    tiles.build_tiles(manifest.build_manifest())


def _run_footprint() -> None:
    from coverage_pipeline import footprint, manifest

    footprint.build_footprint(manifest.build_manifest())


def _run_summary() -> None:
    from coverage_pipeline import manifest, summary

    summary.print_summary(manifest.build_manifest())


RUNNERS = {
    "ingest": _run_ingest,
    "reduce": _run_reduce,
    "dissolve": _run_dissolve,
    "coarsen": _run_coarsen,
    "tiles": _run_tiles,
    "footprint": _run_footprint,
    "summary": _run_summary,
}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="coverage_pipeline",
        description="Turn FCC BDC H3 coverage GeoPackages into a PMTiles archive.",
    )
    parser.add_argument(
        "stages",
        nargs="+",
        metavar="STAGE",
        help=f"one or more of: {', '.join(STAGES)}, or 'all'",
    )
    args = parser.parse_args(argv)

    requested: list[str] = []
    for stage in args.stages:
        if stage == "all":
            requested.extend(STAGES)
        elif stage in RUNNERS:
            requested.append(stage)
        else:
            parser.error(f"unknown stage {stage!r}; choose from {', '.join((*STAGES, 'all'))}")

    for stage in requested:
        print(f"\n=== {stage} ===", flush=True)
        RUNNERS[stage]()
    return 0


if __name__ == "__main__":
    sys.exit(main())
