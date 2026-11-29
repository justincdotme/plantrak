import math
from itertools import pairwise

import numpy as np
import pytest
import shapely

from coverage_pipeline.scoring import (
    EARTH_RADIUS_M,
    METERS_PER_MILE,
    Gap,
    TierIndex,
    find_gaps,
    haversine_m,
    rank,
    sample_line,
    summarize,
    tier_series,
)

HALF_MILE_M = METERS_PER_MILE / 2


def meridian(length_m: float) -> list[tuple[float, float]]:
    """A due-north segment, whose haversine length is exactly R times the latitude delta."""
    return [(0.0, 0.0), (0.0, math.degrees(length_m / EARTH_RADIUS_M))]


def samples_every_half_mile(count: int):
    return sample_line(meridian(HALF_MILE_M * (count - 1)), HALF_MILE_M)


def test_sample_line_spacing_and_endpoints():
    s = sample_line(meridian(10_000), 500)
    assert len(s) == 21
    assert s[0].mile == pytest.approx(0.0, abs=1e-9)
    assert s[-1].mile == pytest.approx(10_000 / METERS_PER_MILE, rel=1e-9)
    steps = [b.mile - a.mile for a, b in pairwise(s)]
    assert all(d == pytest.approx(500 / METERS_PER_MILE, rel=1e-6) for d in steps)


def test_sample_line_appends_the_final_vertex_on_a_partial_interval():
    s = sample_line(meridian(10_250), 500)
    assert len(s) == 22
    assert s[-1].mile == pytest.approx(10_250 / METERS_PER_MILE, rel=1e-9)
    assert s[-1].mile - s[-2].mile < 500 / METERS_PER_MILE


def test_sample_line_follows_the_polyline_through_a_bend():
    corner = [(0.0, 0.0), (0.0, 0.05), (0.05, 0.05)]
    s = sample_line(corner, 500)
    assert s[0].lat == pytest.approx(0.0, abs=1e-9)
    # After the bend the samples must gain longitude, which a straight line between the
    # endpoints would never do.
    assert s[-1].lon > 0.04
    assert max(abs(p.lon) for p in s if p.lat < 0.049) < 1e-6


def test_sample_line_rejects_degenerate_input():
    with pytest.raises(ValueError):
        sample_line([(0.0, 0.0)], 500)
    with pytest.raises(ValueError, match="zero length"):
        sample_line([(0.0, 0.0), (0.0, 0.0)], 500)


def test_haversine_matches_a_known_meridian_arc():
    assert haversine_m(0, 0, 0, 1) == pytest.approx(math.pi * EARTH_RADIUS_M / 180, rel=1e-9)


def test_gap_at_route_start_is_detected():
    gaps = find_gaps([0, 0, 0, 3, 3], samples_every_half_mile(5))
    # Gap ends where coverage resumes (sample 3 at mile 1.5), not at the last dead sample.
    assert [(g.start_mile, g.end_mile) for g in gaps] == [(0.0, pytest.approx(1.5, rel=1e-6))]


def test_gap_running_to_route_end_is_closed_at_the_final_sample():
    gaps = find_gaps([3, 3, 0, 0, 0], samples_every_half_mile(5))
    assert len(gaps) == 1
    assert gaps[-1].end_mile == pytest.approx(2.0, rel=1e-6)


def test_two_gaps_separated_by_one_covered_sample_are_not_merged():
    gaps = find_gaps([0, 0, 3, 0, 0], samples_every_half_mile(5))
    assert len(gaps) == 2
    assert gaps[0].sample_count == 2
    assert gaps[1].sample_count == 2


def test_unknown_samples_do_not_become_gaps():
    assert find_gaps([3, None, None, 3], samples_every_half_mile(4)) == []


def test_unknown_samples_terminate_a_gap_rather_than_extending_it():
    gaps = find_gaps([0, 0, None, 0], samples_every_half_mile(4))
    assert len(gaps) == 2
    assert gaps[0].sample_count == 2
    assert gaps[1].sample_count == 1


def test_gap_length_is_end_minus_start():
    assert Gap(1.0, 4.0, 7).length_mi == 3.0


def test_single_sample_dead_zone_has_nonzero_length():
    gaps = find_gaps([3, 0, 3], samples_every_half_mile(3))
    assert len(gaps) == 1
    assert gaps[0].sample_count == 1
    assert gaps[0].length_mi == pytest.approx(0.5, rel=1e-6)


def test_summarize_percentages_cover_the_whole_route():
    samples = samples_every_half_mile(5)
    score = summarize("vzw", [5, 3, 0, None, 1], samples)
    total = sum(score.pct_at(t) for t in (5, 3, 1, 0))
    unknown_pct = 100.0 * score.unknown_count / score.sample_count
    assert total + unknown_pct == pytest.approx(100.0)
    assert score.pct_at_least(2) == pytest.approx(40.0)
    assert score.pct_at_least(1) == pytest.approx(60.0)
    assert score.total_miles == pytest.approx(2.0, rel=1e-6)


def test_tier_index_returns_zero_for_unknown_cells():
    index = TierIndex(np.array([10, 20, 30], dtype=np.uint64), np.array([5, 3, 1], dtype=np.uint8))
    got = index.lookup(np.array([5, 20, 31, 30], dtype=np.uint64))
    assert got.tolist() == [0, 3, 0, 1]


def test_tier_index_on_an_empty_table_scores_everything_zero():
    index = TierIndex(np.empty(0, dtype=np.uint64), np.empty(0, dtype=np.uint8))
    assert index.lookup(np.array([1, 2], dtype=np.uint64)).tolist() == [0, 0]


def test_tier_series_marks_samples_outside_the_footprint_unknown():
    samples = samples_every_half_mile(3)
    index = TierIndex(np.empty(0, dtype=np.uint64), np.empty(0, dtype=np.uint8))
    # A box that contains only the first sample.
    box = shapely.box(-1.0, -1.0, 1.0, samples[0].lat + 1e-6)
    series = tier_series(samples, index, box)
    assert series[0] == 0
    assert series[1] is None and series[2] is None


def _score(slug, series):
    return summarize(slug, series, samples_every_half_mile(len(series)))


def test_objectives_select_different_winners():
    # alpha has no dead miles but no 5G; beta has 5G plus a dead stretch; gamma is voice only.
    scores = {
        "alpha": _score("alpha", [3, 3, 3, 3]),
        "beta": _score("beta", [5, 5, 0, 0]),
        "gamma": _score("gamma", [1, 1, 1, 1]),
    }
    assert rank(scores, "min_no_coverage")[0] == "alpha"
    assert rank(scores, "max_5g")[0] == "beta"
    assert rank(scores, "max_voice")[0] == "alpha"


def test_min_no_coverage_breaks_ties_on_voice_then_on_data():
    scores = {
        "alpha": _score("alpha", [1, 1, 3, 3]),
        "beta": _score("beta", [3, 3, 3, 3]),
    }
    assert rank(scores, "min_no_coverage") == ["beta", "alpha"]


def test_rank_rejects_an_unknown_objective():
    with pytest.raises(ValueError, match="unknown objective"):
        rank({}, "maximize_vibes")
