import h3
import numpy as np
import pytest

from coverage_pipeline.coarsen import aggregate_to_coarse

COARSE_RES = 6


def _make_children(parent_h3_str: str) -> list[int]:
    """All res-9 children of a res-6 cell."""
    return [h3.str_to_int(c) for c in h3.cell_to_children(parent_h3_str, 9)]


# A res-6 cell near Las Vegas
PARENT = "86268e0c7ffffff"


@pytest.fixture()
def all_children():
    return _make_children(PARENT)


def test_single_child_propagates_tier(all_children):
    """A parent with one high-tier child takes that tier (corridor case)."""
    cells = np.array([all_children[0]], dtype=np.uint64)
    tiers = np.array([5], dtype=np.uint8)
    parents, assigned = aggregate_to_coarse(cells, tiers, COARSE_RES)
    assert len(parents) == 1
    assert assigned[0] == 5


def test_max_wins_over_majority(all_children):
    """The highest tier among children wins, even if it is a minority."""
    cells = np.array(all_children, dtype=np.uint64)
    tiers = np.full(len(cells), 1, dtype=np.uint8)
    tiers[0] = 5
    parents, assigned = aggregate_to_coarse(cells, tiers, COARSE_RES)
    assert len(parents) == 1
    assert assigned[0] == 5


def test_no_covered_children_omits_parent():
    """A parent whose res-9 children have no coverage data is not emitted."""
    parents, _assigned = aggregate_to_coarse(
        np.array([], dtype=np.uint64),
        np.array([], dtype=np.uint8),
        COARSE_RES,
    )
    assert len(parents) == 0


def test_mixed_tiers_picks_highest(all_children):
    """With children at tiers 1, 3, and 4, the parent gets tier 4."""
    cells = np.array(all_children, dtype=np.uint64)
    tiers = np.full(len(cells), 1, dtype=np.uint8)
    tiers[:50] = 4
    tiers[50:150] = 3
    parents, assigned = aggregate_to_coarse(cells, tiers, COARSE_RES)
    assert len(parents) == 1
    assert assigned[0] == 4


@pytest.mark.parametrize("coarse_res", [6, 7])
def test_resolution_parameter(all_children, coarse_res):
    """The coarse_res parameter controls which resolution parents are produced."""
    cells = np.array(all_children, dtype=np.uint64)
    tiers = np.full(len(cells), 3, dtype=np.uint8)
    parents, _assigned = aggregate_to_coarse(cells, tiers, coarse_res)
    assert len(parents) > 0
    for p in parents:
        assert h3.get_resolution(h3.int_to_str(int(p))) == coarse_res


def test_multiple_parents(all_children):
    """Children belonging to two different parents produce two parent entries."""
    parent2 = "86268e0cfffffff"
    children2 = _make_children(parent2)
    cells = np.array(all_children[:10] + children2[:5], dtype=np.uint64)
    tiers = np.array([5] * 10 + [3] * 5, dtype=np.uint8)
    parents, assigned = aggregate_to_coarse(cells, tiers, COARSE_RES)
    assert len(parents) == 2
    # Each parent gets its own max
    tier_set = set(assigned.tolist())
    assert tier_set == {5, 3}
