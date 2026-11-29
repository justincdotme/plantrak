"""Minimal GeoPackages for tests, built with stdlib sqlite3.

Only the tables the pipeline actually reads are created: gpkg_contents (to resolve the feature
table name) and the feature table itself.
"""

import sqlite3
from pathlib import Path

from coverage_pipeline.tiers import TECH_SPEEDS

TECHNOLOGY_FOR_TOKEN = {"4GLTE": 400, "5GNR_7_1": 500, "5GNR_35_3": 500, "3G": 300}

BROADBAND_DDL = """
CREATE TABLE "{table}" (
  "fid" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "geom" POLYGON, "frn" TEXT(80), "providerid" INTEGER, "brandname" TEXT(80),
  "technology" MEDIUMINT, "mindown" REAL, "minup" REAL, "minsignal" MEDIUMINT,
  "environmnt" MEDIUMINT, "h3_res9_id" TEXT(80)
)
"""

VOICE_DDL = """
CREATE TABLE "{table}" (
  "fid" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "geom" POLYGON, "frn" TEXT(80), "providerid" INTEGER, "brandname" TEXT(80),
  "environmnt" MEDIUMINT, "h3_res9_id" TEXT(80)
)
"""


def make_fixture_gpkg(
    path: Path,
    *,
    table: str,
    rows: list[tuple[str, int]],
    tech_token: str = "4GLTE",
    provider_id: int = 131425,
    brand_name: str = "Verizon",
) -> Path:
    is_voice = tech_token == "MobileVoice"
    conn = sqlite3.connect(path)
    try:
        conn.execute(
            "CREATE TABLE gpkg_contents ("
            "table_name TEXT PRIMARY KEY, data_type TEXT, identifier TEXT, description TEXT,"
            "last_change TEXT, min_x DOUBLE, min_y DOUBLE, max_x DOUBLE, max_y DOUBLE,"
            "srs_id INTEGER)"
        )
        conn.execute(
            "INSERT INTO gpkg_contents VALUES (?, 'features', ?, '', '', -120, 35, -114, 42, 4326)",
            (table, table),
        )
        conn.execute((VOICE_DDL if is_voice else BROADBAND_DDL).format(table=table))
        if is_voice:
            conn.executemany(
                f'INSERT INTO "{table}" (frn, providerid, brandname, environmnt, h3_res9_id)'
                " VALUES ('0000000001', ?, ?, ?, ?)",
                [(provider_id, brand_name, env, cell) for cell, env in rows],
            )
        else:
            down, up = TECH_SPEEDS[tech_token]
            conn.executemany(
                f'INSERT INTO "{table}" (frn, providerid, brandname, technology, mindown, minup,'
                " minsignal, environmnt, h3_res9_id)"
                " VALUES ('0000000001', ?, ?, ?, ?, ?, -100, ?, ?)",
                [
                    (provider_id, brand_name, TECHNOLOGY_FOR_TOKEN[tech_token], down, up, env, cell)
                    for cell, env in rows
                ],
            )
        conn.commit()
    finally:
        conn.close()
    return path
