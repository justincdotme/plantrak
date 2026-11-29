"""The ordinal coverage ladder and the FCC codes that feed it."""

TECH_TO_TIER = {
    "5GNR_35_3": 5,
    "5GNR_7_1": 4,
    "4GLTE": 3,
    "3G": 2,
    "MobileVoice": 1,
}

TIER_LABELS = {
    5: "5G-NR ≥35/3 Mbps",
    4: "5G-NR ≥7/1 Mbps",
    3: "4G LTE ≥5/1 Mbps",
    2: "3G data",
    1: "Voice/text only",
    0: "No coverage",
}

# FCC technology codes carried in the broadband files. Voice files have no technology column.
TECHNOLOGY_CODES = {300: "3G", 400: "4GLTE", 500: "5GNR"}

# Speed floors the filename token promises, cross-checked against mindown/minup in the data.
TECH_SPEEDS = {
    "5GNR_35_3": (35.0, 3.0),
    "5GNR_7_1": (7.0, 1.0),
    "4GLTE": (5.0, 1.0),
    "3G": (0.2, 0.05),
}

ENV_OUTDOOR = "outdoor"
ENV_VEHICLE = "vehicle"
ENVIRONMENTS = (ENV_VEHICLE, ENV_OUTDOOR)

# environment column values. Verified against minsignal distributions; see CLAUDE.md.
ENV_CODE_OUTDOOR_ONLY = 0
ENV_CODE_IN_VEHICLE = 1


def tier_for_source(tech_token: str) -> int:
    try:
        return TECH_TO_TIER[tech_token]
    except KeyError:
        raise ValueError(f"unknown technology token: {tech_token!r}") from None
