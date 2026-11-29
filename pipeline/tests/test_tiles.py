from pathlib import Path

import pytest

from coverage_pipeline.tiles import (
    tippecanoe_coarse_command,
    tippecanoe_detail_command,
    tippecanoe_middle_command,
)

DUMMY_SOURCE = Path("/tmp/coverage.geojsonl")
DUMMY_OUT = Path("/tmp/coverage.pmtiles")

# Flags that remove tippecanoe's per-tile size and feature caps. Reintroducing any of these
# inflates overview tiles to tens of megabytes and freezes the browser.
BANNED_FLAGS = [
    "-pk",
    "--no-tile-size-limit",
    "-pf",
    "--no-feature-limit",
    "-pn",
    "--no-simplification-of-shared-nodes",
]

COMMANDS = [
    ("coarse", tippecanoe_coarse_command),
    ("middle", tippecanoe_middle_command),
    ("detail", tippecanoe_detail_command),
]


@pytest.mark.parametrize("flag", BANNED_FLAGS)
@pytest.mark.parametrize("label,cmd_fn", COMMANDS, ids=["coarse", "middle", "detail"])
def test_argv_never_contains_uncapping_flags(label, cmd_fn, flag):
    argv = cmd_fn(DUMMY_SOURCE, DUMMY_OUT)
    assert flag not in argv, f"{flag} reintroduced in {label} tippecanoe argv"


@pytest.mark.parametrize("label,cmd_fn", COMMANDS, ids=["coarse", "middle", "detail"])
def test_argv_keeps_maxzoom_unsimplified(label, cmd_fn):
    """Scoring reads polygons at maxzoom; -pS prevents simplification there."""
    argv = cmd_fn(DUMMY_SOURCE, DUMMY_OUT)
    assert "-pS" in argv


@pytest.mark.parametrize("label,cmd_fn", COMMANDS, ids=["coarse", "middle", "detail"])
def test_argv_keeps_auto_drop(label, cmd_fn):
    """-as keeps all providers visible at overview zooms by dropping only when needed."""
    argv = cmd_fn(DUMMY_SOURCE, DUMMY_OUT)
    assert "-as" in argv


@pytest.mark.parametrize("label,cmd_fn", COMMANDS, ids=["coarse", "middle", "detail"])
def test_argv_does_not_use_aggressive_simplification(label, cmd_fn):
    """-S 10 destroyed 97% of features at overview zooms; the three-source pyramid replaces it."""
    argv = cmd_fn(DUMMY_SOURCE, DUMMY_OUT)
    if "-S" in argv:
        idx = argv.index("-S")
        assert idx + 1 >= len(argv) or argv[idx + 1] != "10", (
            f"-S 10 found in {label} argv; this destroys overview geometry"
        )
