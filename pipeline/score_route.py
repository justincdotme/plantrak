#!/usr/bin/env python3
"""Score a route against the reduced coverage tables, before the UI exists."""

import argparse
import json
import sys
from pathlib import Path

import shapely

sys.path.insert(0, str(Path(__file__).resolve().parent))

from coverage_pipeline import paths
from coverage_pipeline.config import load_config
from coverage_pipeline.scoring import (
    OBJECTIVES,
    SAMPLE_INTERVAL_M,
    ProviderScore,
    TierIndex,
    rank,
    sample_line,
    summarize,
    tier_series,
)
from coverage_pipeline.tiers import ENVIRONMENTS, TIER_LABELS


def load_route(path: Path) -> list[tuple[float, float]]:
    """Accepts a GeoJSON LineString, a Feature or FeatureCollection wrapping one or OSRM JSON."""
    raw = json.loads(path.read_text())

    if "routes" in raw:
        geometry = raw["routes"][0]["geometry"]
        if isinstance(geometry, str):
            raise ValueError(
                "OSRM route geometry is an encoded polyline; request geometries=geojson"
            )
        return [tuple(c[:2]) for c in geometry["coordinates"]]

    node = raw
    if node.get("type") == "FeatureCollection":
        node = node["features"][0]
    if node.get("type") == "Feature":
        node = node["geometry"]
    if node.get("type") != "LineString":
        raise ValueError(f"expected a LineString, got {node.get('type')!r}")
    return [tuple(c[:2]) for c in node["coordinates"]]


def load_footprint(path: Path) -> shapely.Geometry | None:
    if not path.exists():
        print(
            f"warning: {path} missing, every sample is treated as inside the data",
            file=sys.stderr,
        )
        return None
    raw = json.loads(path.read_text())
    node = raw["geometry"] if raw.get("type") == "Feature" else raw
    return shapely.geometry.shape(node)


def print_score(score: ProviderScore, display_name: str) -> None:
    print(f"\n{display_name} ({score.provider})")
    for tier in sorted(TIER_LABELS, reverse=True):
        if tier == 0 or score.tier_counts.get(tier):
            print(
                f"  tier {tier}  {TIER_LABELS[tier]:<22}"
                f"{score.pct_at(tier):>6.1f}%  {score.miles_at(tier):>8.1f} mi"
            )
    if score.unknown_count:
        pct = 100.0 * score.unknown_count / score.sample_count
        print(f"  unknown   no data loaded here      {pct:>6.1f}%  {score.unknown_miles:>8.1f} mi")
    print(f"  any data (tier >= 2):  {score.pct_at_least(2):>5.1f}%")
    print(f"  at least voice (>= 1): {score.pct_at_least(1):>5.1f}%")
    gap = score.longest_gap
    if gap:
        print(
            f"  longest no-coverage gap: {gap.length_mi:.1f} mi "
            f"(mile {gap.start_mile:.1f} to {gap.end_mile:.1f})"
        )
    else:
        print("  longest no-coverage gap: none")
    print(f"  gaps over 1 mile: {score.gaps_over_mile}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--route", type=Path, required=True, help="GeoJSON LineString or OSRM JSON")
    parser.add_argument("--env", choices=ENVIRONMENTS, default="vehicle")
    parser.add_argument("--providers", default="", help="comma-separated slugs, default all")
    parser.add_argument("--interval-m", type=float, default=SAMPLE_INTERVAL_M)
    parser.add_argument("--objective", choices=OBJECTIVES, default="min_no_coverage")
    parser.add_argument("--reduced-root", type=Path, default=paths.REDUCED)
    parser.add_argument("--footprint", type=Path, default=paths.FOOTPRINT)
    args = parser.parse_args(argv)

    coords = load_route(args.route)
    samples = sample_line(coords, args.interval_m)
    footprint = load_footprint(args.footprint)

    wanted = {s.strip() for s in args.providers.split(",") if s.strip()}
    providers = [p for p in load_config().providers if not wanted or p.slug in wanted]
    if not providers:
        parser.error(f"no providers matched {args.providers!r}")

    print(
        f"{samples[-1].mile:.1f} mi route, {len(samples)} samples every "
        f"{args.interval_m:.0f} m, environment {args.env}"
    )

    scores: dict[str, ProviderScore] = {}
    for provider in providers:
        part = (
            args.reduced_root / f"provider={provider.slug}" / f"env={args.env}" / "part-0.parquet"
        )
        if not part.exists():
            parser.error(f"{part} missing; run the reduce stage first")
        series = tier_series(samples, TierIndex.from_parquet(part), footprint)
        scores[provider.slug] = summarize(provider.slug, series, samples)
        print_score(scores[provider.slug], provider.display_name)

    order = rank(scores, args.objective)
    names = {p.slug: p.display_name for p in providers}
    print(f"\nwinner ({args.objective}): " + " > ".join(names[s] for s in order))
    return 0


if __name__ == "__main__":
    sys.exit(main())
