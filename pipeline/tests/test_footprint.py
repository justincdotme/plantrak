import io
import zipfile

import pytest

from coverage_pipeline.footprint import (
    BoundarySourceError,
    _gdal_path,
    find_boundary_source,
)


def _shapefile_zip(names=("cb_2025_us_state_500k.shp", "cb_2025_us_state_500k.dbf")) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for name in names:
            z.writestr(name, b"")
    return buf.getvalue()


def _write(path, payload: bytes):
    path.write_bytes(payload)
    return path


def test_plain_shapefile_zip_reads_directly(tmp_path):
    src = _write(tmp_path / "cb_2025_us_state_500k.zip", _shapefile_zip())
    assert _gdal_path(src) == f"/vsizip/{src}/cb_2025_us_state_500k.shp"


def test_all_bundle_reaches_the_nested_state_layer(tmp_path):
    outer = io.BytesIO()
    with zipfile.ZipFile(outer, "w") as z:
        z.writestr("cb_2025_us_county_500k.zip", _shapefile_zip(("county.shp",)))
        z.writestr("cb_2025_us_state_500k.zip", _shapefile_zip())
        z.writestr("cb_2025_us_tract_500k.zip", _shapefile_zip(("tract.shp",)))
    src = _write(tmp_path / "cb_2025_us_all_500k.zip", outer.getvalue())

    assert _gdal_path(src) == (
        f"/vsizip//vsizip/{src}/cb_2025_us_state_500k.zip/cb_2025_us_state_500k.shp"
    )


def test_bundle_without_a_state_layer_is_rejected(tmp_path):
    outer = io.BytesIO()
    with zipfile.ZipFile(outer, "w") as z:
        z.writestr("cb_2025_us_county_500k.zip", _shapefile_zip(("county.shp",)))
    src = _write(tmp_path / "cb_2025_us_all_500k.zip", outer.getvalue())

    with pytest.raises(ValueError, match="no single state layer"):
        _gdal_path(src)


def test_ambiguous_shapefile_zip_is_rejected(tmp_path):
    src = _write(tmp_path / "cb_2025_us_state_500k.zip", _shapefile_zip(("a.shp", "b.shp")))
    with pytest.raises(ValueError, match=r"expected one \.shp"):
        _gdal_path(src)


def test_non_zip_source_passes_through(tmp_path):
    src = tmp_path / "states.geojson"
    src.write_text("{}")
    assert _gdal_path(src) == str(src)


def test_state_archive_is_preferred_over_the_all_bundle(tmp_path):
    _write(tmp_path / "cb_2025_us_all_500k.zip", _shapefile_zip())
    _write(tmp_path / "cb_2025_us_state_500k.zip", _shapefile_zip())
    assert find_boundary_source(tmp_path).name == "cb_2025_us_state_500k.zip"


def test_missing_boundary_source_says_what_to_download(tmp_path):
    with pytest.raises(BoundarySourceError, match="cb_YYYY_us_state_500k"):
        find_boundary_source(tmp_path)
