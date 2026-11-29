import pytest

from coverage_pipeline.manifest import build_manifest, report_gaps

VZW_NV_LTE = "bdc_32_131425_4GLTE_mobile_broadband_h3_D25_04aug2026.zip"
VZW_NV_VOICE = "bdc_32_131425_MobileVoice_mobile_voice_h3_D25_04aug2026.zip"
VZW_NV_NR71 = "bdc_32_131425_5GNR_7_1_mobile_broadband_h3_D25_04aug2026.zip"
VZW_NV_NR35 = "bdc_32_131425_5GNR_35_3_mobile_broadband_h3_D25_04aug2026.zip"


def _tree(root, carrier, state, names):
    d = root / carrier / state
    d.mkdir(parents=True, exist_ok=True)
    for n in names:
        (d / n).touch()
    return d


def test_build_manifest_parses_filenames(tmp_path):
    _tree(tmp_path, "vzw", "nevada", [VZW_NV_LTE])
    m = build_manifest(tmp_path)
    (sf,) = m.files
    assert (sf.state_fips, sf.provider_id, sf.tech_token, sf.tier) == ("32", 131425, "4GLTE", 3)
    assert sf.carrier_dir == "vzw"
    assert sf.state_dir == "nevada"
    assert sf.vintage_code == "D25"
    assert sf.generated == "04aug2026"
    assert sf.is_voice is False


def test_voice_files_are_flagged(tmp_path):
    _tree(tmp_path, "vzw", "nevada", [VZW_NV_VOICE])
    (sf,) = build_manifest(tmp_path).files
    assert sf.is_voice is True
    assert sf.tier == 1


def test_carriers_and_states_come_from_the_tree(tmp_path):
    _tree(tmp_path, "vzw", "nevada", [VZW_NV_LTE])
    _tree(tmp_path, "att", "oregon", ["bdc_41_130077_4GLTE_mobile_broadband_h3_D25_04aug2026.zip"])
    m = build_manifest(tmp_path)
    assert m.carriers == ("att", "vzw")
    assert m.states == ("32", "41")
    assert m.vintage_code == "D25"


def test_unrecognized_filename_raises(tmp_path):
    _tree(tmp_path, "vzw", "nevada", ["totally_not_bdc.zip"])
    with pytest.raises(ValueError, match="unrecognized"):
        build_manifest(tmp_path)


def test_mixed_vintages_raise(tmp_path):
    _tree(
        tmp_path,
        "vzw",
        "nevada",
        [VZW_NV_LTE, "bdc_32_131425_4GLTE_mobile_broadband_h3_J25_04aug2026.zip"],
    )
    with pytest.raises(ValueError, match="vintage"):
        build_manifest(tmp_path)


def test_report_gaps_flags_missing_voice(tmp_path):
    _tree(tmp_path, "vzw", "nevada", [VZW_NV_LTE, VZW_NV_NR71, VZW_NV_NR35])
    gaps = report_gaps(build_manifest(tmp_path))
    assert len(gaps) == 1
    assert "MobileVoice" in gaps[0]
    assert "vzw" in gaps[0]
    assert "32" in gaps[0]


def test_report_gaps_is_empty_for_a_complete_carrier_state(tmp_path):
    _tree(tmp_path, "vzw", "nevada", [VZW_NV_LTE, VZW_NV_NR71, VZW_NV_NR35, VZW_NV_VOICE])
    assert report_gaps(build_manifest(tmp_path)) == []


def test_provider_list_resolves_display_names(tmp_path):
    import csv
    import io
    import zipfile

    _tree(tmp_path, "vzw", "nevada", [VZW_NV_LTE])
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["frn", "provider_id", "holding_company"])
    w.writerow(["0002073203", "131425", "Verizon Communications Inc."])
    w.writerow(["0002109213", "131425", "Verizon Communications Inc."])
    with zipfile.ZipFile(tmp_path / "bdc_us_provider_list_D25_04aug2026.zip", "w") as z:
        z.writestr("bdc_us_provider_list_D25_04aug2026.csv", buf.getvalue())

    m = build_manifest(tmp_path)
    assert m.provider_names[131425] == "Verizon Communications Inc."


def test_missing_provider_list_is_tolerated(tmp_path):
    _tree(tmp_path, "vzw", "nevada", [VZW_NV_LTE])
    assert build_manifest(tmp_path).provider_names == {}


ATT_NV_LTE = "bdc_32_130077_4GLTE_mobile_broadband_h3_D25_04aug2026.zip"
ATT_NV_NR71 = "bdc_32_130077_5GNR_7_1_mobile_broadband_h3_D25_04aug2026.zip"
ATT_NV_NR35 = "bdc_32_130077_5GNR_35_3_mobile_broadband_h3_D25_04aug2026.zip"
ATT_NV_VOICE = "bdc_32_130077_MobileVoice_mobile_voice_h3_D25_04aug2026.zip"
ATT_OR_LTE = "bdc_41_130077_4GLTE_mobile_broadband_h3_D25_04aug2026.zip"
ATT_OR_NR71 = "bdc_41_130077_5GNR_7_1_mobile_broadband_h3_D25_04aug2026.zip"
ATT_OR_NR35 = "bdc_41_130077_5GNR_35_3_mobile_broadband_h3_D25_04aug2026.zip"
ATT_OR_VOICE = "bdc_41_130077_MobileVoice_mobile_voice_h3_D25_04aug2026.zip"


def test_report_gaps_detects_carrier_missing_entire_state(tmp_path):
    """When one carrier has no files for a state another carrier covers, report it."""
    _tree(tmp_path, "vzw", "nevada", [VZW_NV_LTE, VZW_NV_NR71, VZW_NV_NR35, VZW_NV_VOICE])
    _tree(tmp_path, "att", "oregon", [ATT_OR_LTE, ATT_OR_NR71, ATT_OR_NR35, ATT_OR_VOICE])
    m = build_manifest(tmp_path)

    gaps = report_gaps(m)

    vzw_or_gaps = [g for g in gaps if "vzw" in g and "41" in g]
    att_nv_gaps = [g for g in gaps if "att" in g and "32" in g]
    assert len(vzw_or_gaps) == 4
    assert len(att_nv_gaps) == 4


def test_report_gaps_empty_when_all_carriers_cover_all_states(tmp_path):
    """Both carriers complete for both states should produce no gaps."""
    _tree(tmp_path, "vzw", "nevada", [VZW_NV_LTE, VZW_NV_NR71, VZW_NV_NR35, VZW_NV_VOICE])
    _tree(tmp_path, "att", "nevada", [ATT_NV_LTE, ATT_NV_NR71, ATT_NV_NR35, ATT_NV_VOICE])
    _tree(
        tmp_path,
        "vzw",
        "oregon",
        [
            "bdc_41_131425_4GLTE_mobile_broadband_h3_D25_04aug2026.zip",
            "bdc_41_131425_5GNR_7_1_mobile_broadband_h3_D25_04aug2026.zip",
            "bdc_41_131425_5GNR_35_3_mobile_broadband_h3_D25_04aug2026.zip",
            "bdc_41_131425_MobileVoice_mobile_voice_h3_D25_04aug2026.zip",
        ],
    )
    _tree(tmp_path, "att", "oregon", [ATT_OR_LTE, ATT_OR_NR71, ATT_OR_NR35, ATT_OR_VOICE])

    assert report_gaps(build_manifest(tmp_path)) == []
