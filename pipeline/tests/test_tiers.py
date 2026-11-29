import pytest

from coverage_pipeline.tiers import TIER_LABELS, tier_for_source


@pytest.mark.parametrize(
    ("tech_token", "expected"),
    [("5GNR_35_3", 5), ("5GNR_7_1", 4), ("4GLTE", 3), ("3G", 2), ("MobileVoice", 1)],
)
def test_tier_for_source(tech_token, expected):
    assert tier_for_source(tech_token) == expected


def test_unknown_technology_raises():
    with pytest.raises(ValueError, match="unknown technology"):
        tier_for_source("6GNR_100_10")


def test_tier_labels_use_fcc_wording():
    assert TIER_LABELS[5] == "5G-NR ≥35/3 Mbps"
    assert TIER_LABELS[1] == "Voice/text only"
    assert TIER_LABELS[0] == "No coverage"
