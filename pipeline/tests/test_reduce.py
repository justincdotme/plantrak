import numpy as np
import pyarrow.parquet as pq
import pytest

from coverage_pipeline.gpkg import read_cells, resolve_table
from coverage_pipeline.manifest import SourceFile
from coverage_pipeline.reduce import best_tier_per_cell, reduce_provider
from coverage_pipeline.tiers import ENV_OUTDOOR, ENV_VEHICLE
from tests.fixtures.gpkg_factory import make_fixture_gpkg

CELL_A = "8928a096007ffff"
CELL_B = "8928a09601bffff"
CELL_C = "8928a096027ffff"


def _source(tmp_path, tech_token, tier):
    return SourceFile(
        zip_path=tmp_path / f"bdc_32_131425_{tech_token}_x.zip",
        carrier_dir="vzw",
        state_dir="nevada",
        state_fips="32",
        provider_id=131425,
        tech_token=tech_token,
        tier=tier,
        vintage_code="D25",
        generated="04aug2026",
        is_voice=tech_token == "MobileVoice",
    )


def _tiers(out_root, slug, env):
    table = pq.read_table(out_root / f"provider={slug}" / f"env={env}" / "part-0.parquet")
    return dict(
        zip(
            [int(c) for c in table["cell"].to_pylist()],
            [int(t) for t in table["tier"].to_pylist()],
            strict=True,
        )
    )


def test_best_tier_per_cell_keeps_the_max_and_sorts():
    cells = np.array([5, 3, 5, 9], dtype=np.uint64)
    tiers = np.array([3, 1, 5, 4], dtype=np.uint8)
    out_cells, out_tiers = best_tier_per_cell(cells, tiers)
    assert out_cells.tolist() == [3, 5, 9]
    assert out_tiers.tolist() == [1, 5, 4]


def test_reduce_takes_best_tier_across_technologies(tmp_path):
    lte = make_fixture_gpkg(
        tmp_path / "lte.gpkg",
        table="inner_name_differs",
        rows=[(CELL_A, 0), (CELL_B, 1)],
        tech_token="4GLTE",
    )
    nr35 = make_fixture_gpkg(
        tmp_path / "nr35.gpkg",
        table="other_inner_name",
        rows=[(CELL_A, 1)],
        tech_token="5GNR_35_3",
    )
    out = tmp_path / "reduced"
    reduce_provider(
        [(lte, _source(tmp_path, "4GLTE", 3)), (nr35, _source(tmp_path, "5GNR_35_3", 5))],
        out,
        "vzw",
    )
    outdoor = _tiers(out, "vzw", ENV_OUTDOOR)
    vehicle = _tiers(out, "vzw", ENV_VEHICLE)
    assert outdoor[int(CELL_A, 16)] == 5
    assert vehicle[int(CELL_A, 16)] == 5
    assert outdoor[int(CELL_B, 16)] == 3
    assert vehicle[int(CELL_B, 16)] == 3


def test_outdoor_only_cells_are_absent_from_the_vehicle_set(tmp_path):
    g = make_fixture_gpkg(
        tmp_path / "lte.gpkg", table="t", rows=[(CELL_A, 0), (CELL_C, 1)], tech_token="4GLTE"
    )
    out = tmp_path / "reduced"
    reduce_provider([(g, _source(tmp_path, "4GLTE", 3))], out, "vzw")
    assert int(CELL_A, 16) in _tiers(out, "vzw", ENV_OUTDOOR)
    assert int(CELL_A, 16) not in _tiers(out, "vzw", ENV_VEHICLE)
    assert int(CELL_C, 16) in _tiers(out, "vzw", ENV_VEHICLE)


def test_voice_only_cells_land_on_tier_one(tmp_path):
    voice = make_fixture_gpkg(
        tmp_path / "voice.gpkg", table="v", rows=[(CELL_A, 1)], tech_token="MobileVoice"
    )
    out = tmp_path / "reduced"
    reduce_provider([(voice, _source(tmp_path, "MobileVoice", 1))], out, "vzw")
    assert _tiers(out, "vzw", ENV_VEHICLE)[int(CELL_A, 16)] == 1


def test_resolve_table_ignores_the_file_stem(tmp_path):
    import sqlite3

    g = make_fixture_gpkg(
        tmp_path / "stem_a.gpkg", table="stem_b", rows=[(CELL_A, 0)], tech_token="4GLTE"
    )
    conn = sqlite3.connect(f"file:{g}?mode=ro", uri=True)
    try:
        assert resolve_table(conn) == "stem_b"
    finally:
        conn.close()


def test_read_cells_matches_h3_string_to_int(tmp_path):
    g = make_fixture_gpkg(
        tmp_path / "t.gpkg", table="t", rows=[(CELL_A, 0), (CELL_B, 1)], tech_token="4GLTE"
    )
    cells, envs = read_cells(g)
    assert sorted(int(c) for c in cells) == sorted([int(CELL_A, 16), int(CELL_B, 16)])
    assert sorted(int(e) for e in envs) == [0, 1]


def test_validate_source_rejects_a_provider_mismatch(tmp_path):
    from coverage_pipeline.gpkg import validate_source

    g = make_fixture_gpkg(
        tmp_path / "t.gpkg", table="t", rows=[(CELL_A, 0)], tech_token="4GLTE", provider_id=999
    )
    with pytest.raises(ValueError, match="does not match filename"):
        validate_source(g, _source(tmp_path, "4GLTE", 3))
