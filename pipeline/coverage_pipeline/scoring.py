"""Route scoring shared by the CLI scorer and mirrored by the browser implementation."""

import math
from dataclasses import dataclass, field
from itertools import pairwise
from pathlib import Path

import h3.api.basic_int as h3i
import numpy as np
import pyarrow.parquet as pq
import shapely

SAMPLE_INTERVAL_M = 500
EARTH_RADIUS_M = 6_371_008.8
METERS_PER_MILE = 1609.344

H3_RESOLUTION = 9

OBJECTIVES = ("min_no_coverage", "max_5g", "max_voice")


@dataclass(frozen=True)
class Sample:
    lon: float
    lat: float
    mile: float


@dataclass(frozen=True)
class Gap:
    start_mile: float
    end_mile: float
    sample_count: int

    @property
    def length_mi(self) -> float:
        return self.end_mile - self.start_mile


@dataclass
class ProviderScore:
    provider: str
    total_miles: float
    sample_count: int
    tier_counts: dict[int, int] = field(default_factory=dict)
    unknown_count: int = 0
    gaps: list[Gap] = field(default_factory=list)

    def miles_at(self, tier: int) -> float:
        return self._miles(self.tier_counts.get(tier, 0))

    def miles_at_least(self, tier: int) -> float:
        return self._miles(sum(c for t, c in self.tier_counts.items() if t >= tier))

    @property
    def unknown_miles(self) -> float:
        return self._miles(self.unknown_count)

    @property
    def longest_gap(self) -> Gap | None:
        return max(self.gaps, key=lambda g: g.length_mi, default=None)

    @property
    def gaps_over_mile(self) -> int:
        return sum(1 for g in self.gaps if g.length_mi > 1.0)

    def pct_at(self, tier: int) -> float:
        if not self.sample_count:
            return 0.0
        return 100.0 * self.tier_counts.get(tier, 0) / self.sample_count

    def pct_at_least(self, tier: int) -> float:
        return 100.0 * self.miles_at_least(tier) / self.total_miles if self.total_miles else 0.0

    def _miles(self, count: int) -> float:
        if not self.sample_count:
            return 0.0
        return self.total_miles * count / self.sample_count


def haversine_m(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = p2 - p1
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(math.sqrt(a))


def sample_line(
    coords: list[tuple[float, float]], interval_m: float = SAMPLE_INTERVAL_M
) -> list[Sample]:
    """Points every interval_m along the polyline, plus the final vertex.

    Vertices of a routed polyline are tens of meters apart, so interpolating linearly in
    degrees between them is accurate to centimeters at this spacing.
    """
    if len(coords) < 2:
        raise ValueError("a route needs at least two coordinates")

    cumulative = [0.0]
    for (lon1, lat1), (lon2, lat2) in pairwise(coords):
        cumulative.append(cumulative[-1] + haversine_m(lon1, lat1, lon2, lat2))
    total = cumulative[-1]
    if total <= 0:
        raise ValueError("route has zero length")

    samples: list[Sample] = []
    segment = 0
    steps = int(total // interval_m)
    for step in range(steps + 1):
        target = step * interval_m
        while segment < len(coords) - 2 and cumulative[segment + 1] < target:
            segment += 1
        span = cumulative[segment + 1] - cumulative[segment]
        frac = 0.0 if span <= 0 else (target - cumulative[segment]) / span
        lon1, lat1 = coords[segment]
        lon2, lat2 = coords[segment + 1]
        samples.append(
            Sample(
                lon=lon1 + (lon2 - lon1) * frac,
                lat=lat1 + (lat2 - lat1) * frac,
                mile=target / METERS_PER_MILE,
            )
        )

    if total - steps * interval_m > 1e-6:
        lon, lat = coords[-1]
        samples.append(Sample(lon=lon, lat=lat, mile=total / METERS_PER_MILE))
    return samples


class TierIndex:
    """Cell to tier lookup over the sorted cell column of a reduced parquet part."""

    def __init__(self, cells: np.ndarray, tiers: np.ndarray) -> None:
        self._cells = cells
        self._tiers = tiers

    @classmethod
    def from_parquet(cls, path: Path) -> "TierIndex":
        table = pq.read_table(path)
        cells = table["cell"].to_numpy(zero_copy_only=False).astype(np.uint64)
        tiers = table["tier"].to_numpy(zero_copy_only=False).astype(np.uint8)
        order = np.argsort(cells, kind="stable")
        return cls(cells[order], tiers[order])

    def lookup(self, cells: np.ndarray) -> np.ndarray:
        if self._cells.size == 0:
            return np.zeros(cells.size, dtype=np.uint8)
        idx = np.clip(np.searchsorted(self._cells, cells), 0, self._cells.size - 1)
        hit = self._cells[idx] == cells
        return np.where(hit, self._tiers[idx], 0).astype(np.uint8)


def sample_cells(samples: list[Sample]) -> np.ndarray:
    return np.fromiter(
        (h3i.latlng_to_cell(s.lat, s.lon, H3_RESOLUTION) for s in samples),
        dtype=np.uint64,
        count=len(samples),
    )


def tier_series(
    samples: list[Sample], index: TierIndex, footprint: shapely.Geometry | None
) -> list[int | None]:
    tiers = index.lookup(sample_cells(samples))
    if footprint is None:
        return [int(t) for t in tiers]
    lons = np.fromiter((s.lon for s in samples), dtype=float, count=len(samples))
    lats = np.fromiter((s.lat for s in samples), dtype=float, count=len(samples))
    shapely.prepare(footprint)
    inside = shapely.contains_xy(footprint, lons, lats)
    return [int(t) if ok else None for t, ok in zip(tiers, inside, strict=True)]


def find_gaps(series: list[int | None], samples: list[Sample], max_tier: int = 0) -> list[Gap]:
    """Runs of samples at or below max_tier. Unknown samples end a run without starting one."""
    gaps: list[Gap] = []
    start: int | None = None
    for i, tier in enumerate(series):
        in_gap = tier is not None and tier <= max_tier
        if in_gap and start is None:
            start = i
        elif not in_gap and start is not None:
            gaps.append(Gap(samples[start].mile, samples[i].mile, i - start))
            start = None
    if start is not None:
        gaps.append(Gap(samples[start].mile, samples[-1].mile, len(series) - start))
    return gaps


def summarize(provider: str, series: list[int | None], samples: list[Sample]) -> ProviderScore:
    counts: dict[int, int] = {}
    unknown = 0
    for tier in series:
        if tier is None:
            unknown += 1
        else:
            counts[tier] = counts.get(tier, 0) + 1
    return ProviderScore(
        provider=provider,
        total_miles=samples[-1].mile if samples else 0.0,
        sample_count=len(series),
        tier_counts=counts,
        unknown_count=unknown,
        gaps=find_gaps(series, samples),
    )


def rank(scores: dict[str, ProviderScore], objective: str = "min_no_coverage") -> list[str]:
    if objective not in OBJECTIVES:
        raise ValueError(f"unknown objective {objective!r}; choose from {OBJECTIVES}")

    def key(item: tuple[str, ProviderScore]) -> tuple:
        slug, s = item
        if objective == "max_5g":
            return (-s.miles_at_least(4), s.miles_at(0), slug)
        if objective == "max_voice":
            return (-s.miles_at_least(1), s.miles_at(0), slug)
        voice_only = s.miles_at_least(0) - s.miles_at_least(2)
        return (s.miles_at(0), voice_only, -s.miles_at_least(3), slug)

    return [slug for slug, _ in sorted(scores.items(), key=key)]
