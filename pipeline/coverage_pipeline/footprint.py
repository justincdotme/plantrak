"""The area where coverage data is actually loaded, used to tell 'no data' from 'no coverage'."""

import io
import json
import re
import zipfile
from pathlib import Path

import pyogrio
import shapely
from shapely.geometry import mapping

from coverage_pipeline import paths
from coverage_pipeline.manifest import STATE_NAMES, Manifest

BOUNDARY_GLOBS = (
    "cb_*_us_state_*.zip",
    "cb_*_us_all_*.zip",
    "*_us_state_*.gpkg",
    "*_us_state_*.geojson",
)

# The Census "all" download is a zip of one zip per geography, so the state layer is nested.
STATE_LAYER_RE = re.compile(r"_us_state_.*\.zip$", re.IGNORECASE)

SIMPLIFY_DEGREES = 0.005

MISSING_MESSAGE = (
    "footprint: no state boundary file found in carrier-trak-data/. Download the Census "
    "cartographic state boundaries (cb_YYYY_us_state_500k) manually and place the zip there, "
    "then re-run."
)


class BoundarySourceError(FileNotFoundError):
    pass


def find_boundary_source(data_root: Path | None = None) -> Path:
    root = data_root or paths.DATA_ROOT
    for pattern in BOUNDARY_GLOBS:
        matches = sorted(root.glob(pattern))
        if matches:
            return matches[0]
    raise BoundarySourceError(MISSING_MESSAGE)


def _sole_shapefile(names: list[str], where: str) -> str:
    shapefiles = [n for n in names if n.lower().endswith(".shp")]
    if len(shapefiles) != 1:
        raise ValueError(f"expected one .shp in {where}, found {shapefiles}")
    return shapefiles[0]


def _gdal_path(source: Path) -> str:
    """A GDAL virtual path, reading the shapefile in place rather than unpacking 330 MB."""
    if source.suffix.lower() != ".zip":
        return str(source)

    with zipfile.ZipFile(source) as outer:
        names = outer.namelist()
        if any(n.lower().endswith(".shp") for n in names):
            return f"/vsizip/{source}/{_sole_shapefile(names, str(source))}"

        nested = [n for n in names if STATE_LAYER_RE.search(n)]
        if len(nested) != 1:
            raise ValueError(
                f"{source} holds no shapefile and no single state layer; saw {sorted(names)}"
            )
        inner_names = zipfile.ZipFile(io.BytesIO(outer.read(nested[0]))).namelist()

    inner_shp = _sole_shapefile(inner_names, f"{source}!{nested[0]}")
    return f"/vsizip//vsizip/{source}/{nested[0]}/{inner_shp}"


def _state_column(columns: list[str]) -> str:
    for candidate in ("STATEFP", "STATE", "GEOID"):
        if candidate in columns:
            return candidate
    raise ValueError(f"no state FIPS column among {columns}")


def build_footprint(
    manifest: Manifest, data_root: Path | None = None, out: Path | None = None
) -> Path:
    out = out or paths.FOOTPRINT
    source = find_boundary_source(data_root)
    gdal_path = _gdal_path(source)
    print(f"  reading {gdal_path}")

    meta, table = pyogrio.read_arrow(gdal_path)
    geometry_column = meta.get("geometry_name") or "wkb_geometry"
    attribute_columns = [c for c in table.column_names if c != geometry_column]
    state_column = _state_column(attribute_columns)

    wanted = set(manifest.states)
    codes = [str(v) for v in table[state_column].to_pylist()]
    geometries = shapely.from_wkb(table[geometry_column].to_pylist())

    selected = [g for code, g in zip(codes, geometries, strict=True) if code in wanted]
    found = {code for code in codes if code in wanted}
    if missing := wanted - found:
        raise ValueError(
            f"{source} has no boundary for state FIPS {sorted(missing)}; "
            "the coverage tree needs every one of them"
        )

    union = shapely.union_all(selected)
    simplified = shapely.simplify(union, SIMPLIFY_DEGREES, preserve_topology=True)

    feature = {
        "type": "Feature",
        "properties": {
            "states": list(manifest.states),
            "stateNames": [STATE_NAMES.get(s, s) for s in manifest.states],
            "source": source.name,
            "simplifyDegrees": SIMPLIFY_DEGREES,
        },
        "geometry": mapping(simplified),
    }
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(feature, separators=(",", ":")) + "\n", encoding="utf-8")
    print(
        f"wrote {out} ({out.stat().st_size / 1e6:.1f} MB) covering "
        f"{len(manifest.states)} states, bounds {[round(b, 3) for b in simplified.bounds]}"
    )
    return out
