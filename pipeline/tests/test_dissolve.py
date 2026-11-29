import h3
import h3.api.basic_int as h3i
import numpy as np
import pytest

from coverage_pipeline.dissolve import cells_to_parents, dissolve_group, partition

SEED = "8928a096007ffff"


@pytest.mark.parametrize("res", [0, 1, 3, 5, 8])
def test_cells_to_parents_matches_h3(res):
    cells = np.array(
        [h3.str_to_int(c) for c in h3.grid_disk(SEED, 3)],
        dtype=np.uint64,
    )
    expected = np.array([h3i.cell_to_parent(int(c), res) for c in cells], dtype=np.uint64)
    assert cells_to_parents(cells, res).tolist() == expected.tolist()


def test_partition_groups_by_shared_parent():
    near = np.array([h3.str_to_int(c) for c in h3.grid_disk(SEED, 1)], dtype=np.uint64)
    far = np.array([h3.str_to_int(h3.latlng_to_cell(-33.9, 151.2, 9))], dtype=np.uint64)
    groups = partition(np.concatenate([near, far]))
    assert len(groups) == 2
    assert sorted(len(g) for g in groups) == [1, 7]


def test_dissolve_group_emits_one_ring_for_a_contiguous_block():
    cells = np.array([h3.str_to_int(c) for c in h3.grid_disk(SEED, 1)], dtype=np.uint64)
    (feature,) = list(dissolve_group(cells, "vzw", "vehicle", 3))
    assert feature["geometry"]["type"] == "MultiPolygon"
    # A filled 7-cell disk dissolves to a single outer ring with no holes.
    assert len(feature["geometry"]["coordinates"]) == 1
    assert len(feature["geometry"]["coordinates"][0]) == 1
    assert feature["properties"] == {"provider": "vzw", "env": "vehicle", "tier": 3}


def test_dissolve_group_emits_geojson_lng_lat_order():
    cells = np.array([h3.str_to_int(SEED)], dtype=np.uint64)
    (feature,) = list(dissolve_group(cells, "vzw", "vehicle", 5))
    lng, lat = feature["geometry"]["coordinates"][0][0][0]
    cell_lat, cell_lng = h3i.cell_to_latlng(h3.str_to_int(SEED))
    assert abs(lng - cell_lng) < 0.01
    assert abs(lat - cell_lat) < 0.01


def test_dissolve_group_tolerates_duplicate_cells():
    cells = np.array([h3.str_to_int(SEED)] * 3, dtype=np.uint64)
    features = list(dissolve_group(cells, "vzw", "outdoor", 1))
    assert len(features) == 1
