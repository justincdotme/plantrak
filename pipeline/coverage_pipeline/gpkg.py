"""Attribute-only reads of BDC GeoPackages.

The stored polygon is exactly the boundary of h3_res9_id, so the geometry column is never read.
That keeps the whole GDAL stack out of the pipeline and makes a 22 GB pass tractable.
"""

import sqlite3
from pathlib import Path

import h3
import numpy as np

from coverage_pipeline.manifest import SourceFile
from coverage_pipeline.tiers import TECH_SPEEDS, TECHNOLOGY_CODES

FETCH_ROWS = 500_000


def connect_readonly(gpkg: Path) -> sqlite3.Connection:
    return sqlite3.connect(f"file:{gpkg}?mode=ro", uri=True)


def resolve_table(conn: sqlite3.Connection) -> str:
    """The feature table name, which does not always match the file stem.

    T-Mobile archives named ..._D25_04aug2026.gpkg carry a table named ..._D25_04may2026.
    """
    rows = conn.execute(
        "SELECT table_name FROM gpkg_contents WHERE data_type = 'features'"
    ).fetchall()
    if len(rows) != 1:
        found = [r[0] for r in rows]
        raise ValueError(f"expected one feature table in gpkg_contents, found {found}")
    return rows[0][0]


def _columns(conn: sqlite3.Connection, table: str) -> set[str]:
    return {r[1] for r in conn.execute(f'PRAGMA table_info("{table}")')}


def read_cells(gpkg: Path) -> tuple[np.ndarray, np.ndarray]:
    """Every row as (uint64 H3 cell, uint8 environmnt code)."""
    conn = connect_readonly(gpkg)
    try:
        table = resolve_table(conn)
        cur = conn.execute(f'SELECT h3_res9_id, environmnt FROM "{table}"')
        cells: list[int] = []
        envs: list[int] = []
        while rows := cur.fetchmany(FETCH_ROWS):
            # An H3 string is the lowercase hex of its uint64 index; int(s, 16) is the same
            # value as h3.str_to_int and an order of magnitude cheaper over tens of millions
            # of rows. validate_source asserts the equivalence per file.
            cells.extend(int(r[0], 16) for r in rows)
            envs.extend(r[1] for r in rows)
    finally:
        conn.close()
    return (
        np.fromiter(cells, dtype=np.uint64, count=len(cells)),
        np.fromiter(envs, dtype=np.uint8, count=len(envs)),
    )


def validate_source(gpkg: Path, expected: SourceFile) -> None:
    """Fail loudly if a file contradicts what its name promises."""
    conn = connect_readonly(gpkg)
    try:
        table = resolve_table(conn)
        cols = _columns(conn, table)
        required = {"h3_res9_id", "environmnt", "providerid", "brandname"}
        if missing := required - cols:
            raise ValueError(f"{gpkg}: missing columns {sorted(missing)}")

        provider_ids = [r[0] for r in conn.execute(f'SELECT DISTINCT providerid FROM "{table}"')]
        if provider_ids != [expected.provider_id]:
            raise ValueError(
                f"{gpkg}: providerid {provider_ids} does not match filename "
                f"provider {expected.provider_id}"
            )

        total, distinct = conn.execute(
            f'SELECT COUNT(*), COUNT(DISTINCT h3_res9_id) FROM "{table}"'
        ).fetchone()
        if total != distinct:
            raise ValueError(
                f"{gpkg}: h3_res9_id repeats ({total} rows, {distinct} distinct). The pipeline "
                "assumes one row per cell per file; see CLAUDE.md."
            )

        env_rows = conn.execute(f'SELECT DISTINCT environmnt FROM "{table}"')
        env_values = sorted(r[0] for r in env_rows)
        if not set(env_values) <= {0, 1}:
            raise ValueError(f"{gpkg}: unexpected environmnt values {env_values}")

        bad_res = conn.execute(
            f"SELECT COUNT(*) FROM \"{table}\" WHERE substr(h3_res9_id, 1, 2) <> '89'"
        ).fetchone()[0]
        if bad_res:
            raise ValueError(f"{gpkg}: {bad_res} cells are not H3 resolution 9")

        sample = conn.execute(f'SELECT h3_res9_id FROM "{table}" LIMIT 1').fetchone()[0]
        if h3.str_to_int(sample) != int(sample, 16):
            raise ValueError(f"{gpkg}: H3 string form is not plain hex, read_cells would be wrong")

        if expected.is_voice:
            if "technology" in cols:
                raise ValueError(f"{gpkg}: voice file unexpectedly carries a technology column")
            return

        techs = [r[0] for r in conn.execute(f'SELECT DISTINCT technology FROM "{table}"')]
        if len(techs) != 1 or TECHNOLOGY_CODES.get(techs[0]) not in expected.tech_token:
            raise ValueError(
                f"{gpkg}: technology {techs} does not match filename token {expected.tech_token!r}"
            )

        want_down, want_up = TECH_SPEEDS[expected.tech_token]
        downs = [r[0] for r in conn.execute(f'SELECT DISTINCT mindown FROM "{table}"')]
        ups = [r[0] for r in conn.execute(f'SELECT DISTINCT minup FROM "{table}"')]
        if [float(d) for d in downs] != [want_down] or [float(u) for u in ups] != [want_up]:
            raise ValueError(
                f"{gpkg}: speeds {downs}/{ups} do not match the {expected.tech_token} "
                f"floor of {want_down}/{want_up}"
            )
    finally:
        conn.close()
